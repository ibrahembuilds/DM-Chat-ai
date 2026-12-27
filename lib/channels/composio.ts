import { createMCPClient, MCPClientError } from "@ai-sdk/mcp";
import type { MetaConnection } from "../types";
import { MetaError } from "./graph";

// Reaching an Instagram account through Composio (composio.dev), for owners who already connected it there. No Meta
// app needed: Composio keeps the Instagram login, we send it tool calls. It speaks MCP, like the Claude connector does.
// Docs: https://docs.composio.dev/docs/composio-connect (add .md to any page for plain text)

const URL = "https://connect.composio.dev/mcp";

// What Composio answers comes from outside, so every field may be missing.
type Obj = Record<string, unknown>;
export const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
export const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
export const str = (v: unknown, max = 4096) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, max) : "");

/** Meta's "log in again" code. It marks the connection as broken until the owner fixes it (see MetaError.tokenDead). */
const DEAD = 190;

/** Turns what went wrong into words the owner can act on. Links are cut out: Instagram's can contain the access token. */
function explain(said: string, status?: number): MetaError {
  if (status === 401 || status === 403) return new MetaError("Composio doesn't accept this key. Copy your consumer key from Composio again and connect with the new one.", DEAD, status);
  if (/2534022/.test(said)) return new MetaError("Instagram didn't accept this reply, because this chat isn't open for replies right now. It opens again when they send a new message.", 10, status);
  if (/code[=: ]+190\b|no active connection|connection.{0,30}(expired|not found|inactive)/i.test(said)) {
    return new MetaError("Composio lost its access to your Instagram account. Connect Instagram again in Composio.", DEAD, status);
  }
  if (status === 429 || /\b429\b|rate limit/i.test(said)) return new MetaError("Composio is limiting how many requests it takes right now. Try again in a few minutes.", 429, 429);
  const clean = said.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 300);
  return new MetaError(clean ? `Composio says: ${clean}` : `Composio answered with an error${status ? ` (${status})` : ""}.`, undefined, status);
}

/** Runs one of Composio's own tools and returns the `data` of its answer. */
async function call(key: string, name: string, args: Obj, timeoutMs = 30_000): Promise<Obj> {
  const signal = AbortSignal.timeout(timeoutMs);
  let client: Awaited<ReturnType<typeof createMCPClient>> | undefined;
  try {
    client = await createMCPClient({
      transport: { type: "http", url: URL, headers: { "x-consumer-api-key": key } },
      clientName: "dm-ai-chat",
      initializationOptions: { signal },
      onUncaughtError: () => {},
    });
    const res = obj(await client.callTool({ name, arguments: args, options: { signal } }));
    const text = list(res.content).map((c) => str(c.text, Infinity)).join("");
    const body = Object.keys(obj(res.structuredContent)).length ? obj(res.structuredContent) : readJson(text);
    // A tool that failed still explains itself in `data`, so that comes first.
    if (!body) throw explain(text || "an answer this app can't read");
    if (body.successful === false && !list(obj(body.data).results).length) throw explain(str(body.error) || str(obj(body.data).message));
    return obj(body.data);
  } catch (err) {
    if (err instanceof MetaError) throw err;
    if (signal.aborted) throw new MetaError("Composio took too long to answer.");
    if (MCPClientError.isInstance(err) && (err.statusCode || err.code)) throw explain(err.message.replace(/^MCP HTTP Transport Error: /, ""), err.statusCode);
    throw new MetaError("Couldn't reach Composio. Check the server's internet connection and try again.");
  } finally {
    void client?.close().catch(() => undefined);
  }
}

function readJson(text: string): Obj | null {
  try {
    return obj(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Runs one Instagram tool (e.g. INSTAGRAM_SEND_TEXT_MESSAGE) on the owner's account. */
async function instagram(link: { key: string; account: string }, slug: string, args: Obj): Promise<Obj> {
  const data = await call(link.key, "COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: slug, account: link.account, arguments: args }], sync_response_to_workbench: false });
  const result = list(data.results)[0] ?? {};
  const response = obj(result.response);
  if (response.successful !== true) throw explain(str(result.error) || str(response.error) || str(obj(response.data).message), Number(obj(response.data).status_code) === 429 ? 429 : undefined);
  return obj(response.data);
}

export interface ComposioAccount {
  id: string;
  name: string;
}

/** The Instagram accounts connected in this Composio account. Free: only calls that reach Instagram count. */
export async function instagramAccounts(key: string): Promise<ComposioAccount[]> {
  const data = await call(key, "COMPOSIO_MANAGE_CONNECTIONS", { toolkits: [{ name: "instagram", action: "list" }] });
  return list(obj(obj(data.results).instagram).accounts)
    .filter((a) => str(a.status).toLowerCase() === "active" && str(a.id))
    .map((a) => {
      const username = str(obj(a.user_info).username, 100);
      return { id: str(a.id, 200), name: username ? `@${username}` : str(a.alias, 100) || str(a.id, 200) };
    });
}

/** Whose Instagram is it, and may we read its messages? Finds problems while connecting, not when a customer writes. */
export async function identify(link: { key: string; account: string }): Promise<{ accountId: string; name: string }> {
  const me = await instagram(link, "INSTAGRAM_GET_USER_INFO", { ig_user_id: "me", fields: "id,user_id,username" });
  const accountId = str(me.user_id, 100);
  if (!accountId) throw new MetaError("Composio didn't say which Instagram account this is. Connect Instagram again in Composio, then try again.");
  await instagram(link, "INSTAGRAM_LIST_ALL_CONVERSATIONS", { limit: 1, fields: "id" });
  return { accountId, name: str(me.username, 100) ? `@${str(me.username, 100)}` : accountId };
}

const FIELDS = "id,created_time,from,to,message,attachments,shares,story,is_unsupported";
/** Messages read per chat in one look. More than this only happens when someone types very fast. */
export const PER_CHAT = 5;

export interface Page {
  chats: { id: string; updatedAt: number; messages: Obj[]; more?: string }[];
  after?: string;
}

/** Instagram writes its times as 2026-12-27T10:00:00+0000. */
export const timeOf = (v: unknown) => Date.parse(str(v).replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));

const after = (paging: unknown) => (str(obj(paging).next, Infinity) ? str(obj(obj(paging).cursors).after, 2000) || undefined : undefined);

/** The chats that changed last, newest first, each with its last messages, newest first. One call, however many there are. */
export async function recentChats(link: { key: string; account: string }, cursor?: string): Promise<Page> {
  const data = await instagram(link, "INSTAGRAM_LIST_ALL_CONVERSATIONS", { limit: 5, fields: `id,updated_time,messages.limit(${PER_CHAT}){${FIELDS}}`, ...(cursor ? { after: cursor } : {}) });
  if (!Array.isArray(data.data)) throw new MetaError("Composio sent an answer this app can't read.");
  return {
    chats: list(data.data).map((c) => ({ id: str(c.id, 500), updatedAt: timeOf(c.updated_time), messages: list(obj(c.messages).data), more: after(obj(c.messages).paging) })),
    after: after(data.paging),
  };
}

/** Older messages of one chat, for when more came in than one look shows. */
export async function olderMessages(link: { key: string; account: string }, chatId: string, cursor: string): Promise<Obj[]> {
  const data = await instagram(link, "INSTAGRAM_LIST_ALL_MESSAGES", { conversation_id: chatId, limit: 25, fields: FIELDS, after: cursor });
  return list(data.data);
}

/** Sends one text. `late` marks a reply you wrote yourself after the 24 hours (Meta's "human agent" permission). */
export async function sendThroughComposio(conn: MetaConnection, userId: string, text: string, late: boolean): Promise<string> {
  const sent = await instagram(conn.composio!, "INSTAGRAM_SEND_TEXT_MESSAGE", { recipient_id: userId, text, ...(late ? { use_human_agent_tag: true } : {}) });
  return str(sent.message_id, 500) || "sent";
}
