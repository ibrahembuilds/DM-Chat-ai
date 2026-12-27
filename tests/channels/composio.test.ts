import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkComposio, connectComposio } from "@/lib/channels/composio-check";
import { checkDue, checkEvery } from "@/lib/channels/composio-pace";
import { publicChannels } from "@/lib/channels/connect";
import { handleInbound } from "@/lib/channels/inbound";
import { newStep } from "@/lib/flows";
import { readDb, updateDb } from "@/lib/store";
import type { Automation, ComposioLink, Step } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";
import { ACCOUNT, connect } from "./helpers";

const KEY = "consumer-key-9876";
const ME = ACCOUNT.instagram;
const MAYA = { id: "900000001", username: "maya.fit" };
const SAM = { id: "900000002", username: "sam.runs" };
type Person = typeof MAYA;

interface Dm {
  id: string;
  from: string;
  at: number;
  text?: string;
  extra?: object;
}

/** Stands in for Composio's MCP server, with an Instagram inbox behind it. */
function fakeComposio(over: { http?: () => Response | undefined; accounts?: object[]; tool?: (slug: string, args: Record<string, unknown>) => string | undefined } = {}) {
  const inbox: { person: Person; dms: Dm[] }[] = [];
  const tools: { slug: string; account?: string; args: Record<string, unknown> }[] = [];
  const headers: (string | null)[] = [];
  let n = 0;
  const iso = (t: number) => new Date(t).toISOString().replace(/\.\d+Z$/, "+0000");
  const dm = (person: Person, from: Person | "me", text: string | undefined, { at = Date.now(), id = `ig-${++n}`, extra = {} }: { at?: number; id?: string; extra?: object } = {}) => {
    let chat = inbox.find((c) => c.person.id === person.id);
    if (!chat) inbox.push((chat = { person, dms: [] }));
    chat.dms.unshift({ id, from: from === "me" ? ME : from.id, at, text, extra });
    return id;
  };
  const show = (person: Person, m: Dm) => ({
    id: m.id,
    created_time: iso(m.at),
    from: m.from === ME ? { id: ME, username: "bright.coaching" } : person,
    to: { data: [m.from === ME ? person : { id: ME, username: "bright.coaching" }] },
    ...(m.text ? { message: m.text } : {}),
    is_unsupported: false,
    ...m.extra,
  });
  const run = (slug: string, args: Record<string, unknown>): unknown => {
    if (slug === "INSTAGRAM_GET_USER_INFO") return { id: "1", user_id: ME, username: "bright.coaching" };
    if (slug === "INSTAGRAM_LIST_ALL_CONVERSATIONS") {
      const sorted = [...inbox].sort((a, b) => b.dms[0].at - a.dms[0].at);
      const start = Number(args.after ?? 0);
      const per = Number(args.limit);
      const page = sorted.slice(start, start + per);
      return {
        data: page.map((c) => ({
          id: `chat-${c.person.id}`,
          updated_time: iso(c.dms[0].at),
          messages: { data: c.dms.slice(0, 5).map((m) => show(c.person, m)), ...(c.dms.length > 5 ? { paging: { cursors: { after: "5" }, next: "https://graph.instagram.com/x?access_token=TOKEN" } } : {}) },
        })),
        ...(sorted.length > start + per ? { paging: { cursors: { after: String(start + per) }, next: "https://graph.instagram.com/x" } } : {}),
      };
    }
    if (slug === "INSTAGRAM_LIST_ALL_MESSAGES") {
      const chat = inbox.find((c) => `chat-${c.person.id}` === args.conversation_id)!;
      return { data: chat.dms.slice(Number(args.after)).map((m) => show(chat.person, m)) };
    }
    if (slug === "INSTAGRAM_SEND_TEXT_MESSAGE") {
      const id = `out-${++n}`;
      const chat = inbox.find((c) => c.person.id === args.recipient_id)!;
      dm(chat.person, "me", String(args.text), { id });
      return { message_id: id };
    }
    throw new Error(`Unexpected tool ${slug}`);
  };
  vi.stubGlobal("fetch", async (input: URL | string, init: RequestInit = {}) => {
    if (!String(input).startsWith("https://connect.composio.dev/mcp")) throw new Error(`Unexpected call to ${String(input)}`);
    if (init.method !== "POST") return new Response(null, { status: 405 });
    headers.push(new Headers(init.headers).get("x-consumer-api-key"));
    const refused = over.http?.();
    if (refused) return refused;
    const msg = JSON.parse(String(init.body)) as { id?: number; method: string; params: { name: string; arguments: Record<string, unknown> } };
    const answer = (result: unknown) => Response.json({ jsonrpc: "2.0", id: msg.id, result });
    if (msg.id === undefined) return new Response(null, { status: 202 });
    if (msg.method === "initialize") return answer({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "composio", version: "1" } });
    if (msg.method !== "tools/call") return Response.json({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Method not found" } });
    const body = (b: unknown) => answer({ content: [{ type: "text", text: JSON.stringify(b) }] });
    if (msg.params.name === "COMPOSIO_MANAGE_CONNECTIONS") {
      return body({ successful: true, data: { results: { instagram: { accounts: over.accounts ?? [{ id: "instagram_one", status: "active", user_info: { username: "bright.coaching" } }] } } }, error: null });
    }
    const [t] = msg.params.arguments.tools as { tool_slug: string; account?: string; arguments: Record<string, unknown> }[];
    tools.push({ slug: t.tool_slug, account: t.account, args: t.arguments });
    const error = over.tool?.(t.tool_slug, t.arguments);
    if (error) return body({ successful: false, data: { results: [{ response: { successful: false, data: { message: error, status_code: 400 }, error }, error, tool_slug: t.tool_slug }] }, error: "1 out of 1 tools failed" });
    return body({ successful: true, data: { results: [{ response: { successful: true, data: run(t.tool_slug, t.arguments) }, tool_slug: t.tool_slug }] }, error: null });
  });
  return { dm, tools, headers, sent: () => tools.filter((t) => t.slug === "INSTAGRAM_SEND_TEXT_MESSAGE") };
}

const link = (over: Partial<ComposioLink> = {}): ComposioLink => {
  const at = new Date(Date.now() - 60 * 60_000).toISOString();
  return { key: KEY, account: "instagram_one", monthlyCalls: 8000, day: at.slice(0, 10), calls: 0, okAt: at, activeAt: at, seen: [], fails: 0, ...over };
};
const connectVia = (over: Partial<ComposioLink> = {}) => connect("instagram", { accessToken: "", appSecret: "", connectedAt: new Date(Date.now() - 60 * 60_000).toISOString(), composio: link(over) });

const say = (text: string) => ({ ...newStep("message"), text }) as Step;
const flow = (...steps: Step[]): Automation => ({
  id: "a1",
  name: "Test",
  enabled: true,
  trigger: "dm",
  keywords: [],
  steps,
  edges: steps.map((s, i) => ({ id: `e${i}`, from: i ? steps[i - 1].id : "trigger", handle: "out", to: s.id })),
  layout: {},
  fired: 0,
});
const look = async () => {
  const { found } = await checkComposio();
  await handleInbound();
  return found;
};
const chats = () => readDb().conversations.filter((c) => c.external);
const conn = () => readDb().channels.instagram!;

beforeEach(() => {
  useTempDataDir();
  updateDb((db) => void (db.automations = [flow(say("Hi {first name}!"))]));
});
afterEach(() => vi.unstubAllGlobals());

describe("connecting", () => {
  it("checks the key, reads whose account it is, and never shows the key to the browser", async () => {
    const composio = fakeComposio();
    const result = await connectComposio({ key: ` ${KEY}\n` });
    if (!("connection" in result)) throw new Error("expected a connection");
    expect(result.connection).toMatchObject({ accountId: ME, name: "@bright.coaching", composio: { key: KEY, account: "instagram_one", monthlyCalls: 8000 } });
    expect(new Set(composio.headers)).toEqual(new Set([KEY]));
    updateDb((db) => void (db.channels.instagram = result.connection));
    const seen = publicChannels(readDb(), "https://app.test");
    expect(JSON.stringify(seen)).not.toContain(KEY);
    expect(seen.instagram).toMatchObject({ name: "@bright.coaching", tokenHint: "••••9876", composio: { monthlyCalls: 8000 } });
  });

  it("asks which account when there are several", async () => {
    fakeComposio({ accounts: [{ id: "a", status: "ACTIVE", user_info: { username: "one" } }, { id: "b", status: "active", alias: "work" }, { id: "c", status: "expired" }] });
    expect(await connectComposio({ key: KEY })).toEqual({ choose: [{ id: "a", name: "@one" }, { id: "b", name: "work" }] });
    expect(await connectComposio({ key: KEY, account: "b" })).toMatchObject({ connection: { composio: { account: "b" } } });
  });

  it("says what to do about a wrong key, a developer key, and Instagram missing in Composio", async () => {
    fakeComposio({ http: () => Response.json({ error: "Authorization required" }, { status: 401 }) });
    await expect(connectComposio({ key: KEY })).rejects.toThrow(/doesn't accept this key/);
    await expect(connectComposio({ key: "uak_123" })).rejects.toThrow(/developer key/);
    fakeComposio({ accounts: [] });
    await expect(connectComposio({ key: KEY })).rejects.toThrow(/Instagram isn't connected in this Composio account/);
  });
});

describe("new messages", () => {
  it("are found, answered once, and our own answer isn't taken for yours", async () => {
    const composio = fakeComposio();
    connectVia();
    composio.dm(MAYA, MAYA, "hello");
    expect(await look()).toBe(1);
    expect(composio.sent()).toMatchObject([{ account: "instagram_one", args: { recipient_id: MAYA.id, text: "Hi there!" } }]);
    expect(chats()).toMatchObject([{ customer: "maya.fit", status: "agent", external: { userId: MAYA.id } }]);
    expect(conn().lastEventAt).toBeTruthy();

    expect(await look()).toBe(0);
    expect(composio.sent()).toHaveLength(1);
    expect(chats()[0].status).toBe("agent");
  });

  it("from before you connected are left alone", async () => {
    const composio = fakeComposio();
    connectVia();
    composio.dm(MAYA, MAYA, "old question", { at: Date.now() - 2 * 60 * 60_000 });
    expect(await look()).toBe(0);
    expect(chats()).toEqual([]);
  });

  it("sent in a burst get one answer", async () => {
    const composio = fakeComposio();
    connectVia();
    const t = Date.now() - 60_000;
    composio.dm(MAYA, MAYA, "hi", { at: t });
    composio.dm(MAYA, MAYA, "how much is it?", { at: t + 5000 });
    composio.dm(MAYA, MAYA, undefined, { at: t + 9000, extra: { attachments: { data: [{ id: "x", image_data: { url: "https://cdn.test/a.jpg" } }] } } });
    await look();
    expect(composio.sent()).toHaveLength(1);
    expect(chats()[0].messages[0]).toMatchObject({ author: "customer", text: "hi\nhow much is it?\n[Photo]", attachments: [{ kind: "photo", url: "https://cdn.test/a.jpg" }] });
    expect(await look()).toBe(0);
  });

  it("you already answered in the Instagram app are shown, not answered again", async () => {
    const composio = fakeComposio();
    connectVia();
    composio.dm(MAYA, MAYA, "how much is it?", { at: Date.now() - 60_000 });
    composio.dm(MAYA, "me", "It's $49, I'll send details", { at: Date.now() - 30_000 });
    await look();
    expect(composio.sent()).toEqual([]);
    expect(chats()[0]).toMatchObject({ status: "needs_you", unread: 0 });
    expect(chats()[0].messages.map((m) => m.author)).toEqual(["customer", "you", "system"]);
  });

  it("sent within the same second keep their order, and an answer from you in that second counts", async () => {
    const c = fakeComposio();
    connectVia();
    updateDb((db) => void (db.automations = [flow(say("Hello!"))]));
    const at = Math.floor(Date.now() / 1000) * 1000 - 5000; // Instagram gives whole seconds
    c.dm(MAYA, MAYA, "hi", { at });
    c.dm(MAYA, MAYA, "send me the program please", { at });
    c.dm(SAM, SAM, "are you open today?", { at });
    c.dm(SAM, "me", "Yes, until 6!", { at });
    await checkComposio();
    await handleInbound();
    const chat = (who: Person) => readDb().conversations.find((x) => x.external?.userId === who.id)!;
    expect(chat(MAYA).messages.find((m) => m.author === "customer")!.text).toBe("hi\nsend me the program please");
    expect(c.sent().map((t) => t.args.recipient_id)).toEqual([MAYA.id]);
    expect(chat(SAM).messages.map((m) => m.text)).toContain("Yes, until 6!");
  });

  it("aren't missed behind many chats where we answered last, or in a very long burst", async () => {
    const composio = fakeComposio();
    connectVia();
    const t = Date.now() - 30_000;
    for (let i = 0; i < 8; i++) composio.dm(SAM, SAM, `line ${i}`, { at: t - 10_000 + i * 1000 });
    for (let i = 0; i < 7; i++) {
      const id = composio.dm({ id: `80000000${i}`, username: `person${i}` }, "me", "Thanks!", { at: t + i * 1000 });
      updateDb((db) => void db.channels.instagram!.composio!.seen.push(id));
    }
    expect(await look()).toBe(1);
    expect(chats()[0].messages[0].text).toBe(Array.from({ length: 8 }, (_, i) => `line ${i}`).join("\n"));
  });
});

describe("sending", () => {
  it("turns buttons into a list, and understands the typed answer", async () => {
    const composio = fakeComposio();
    connectVia();
    const choice = { ...newStep("choice"), question: "What do you need?", options: [{ id: "o1", label: "Prices" }, { id: "o2", label: "Support" }], field: "goal" } as Step;
    const rule = flow(choice, say("Our prices start at $20."));
    rule.edges[1].handle = "o1";
    updateDb((db) => void (db.automations = [rule]));
    composio.dm(MAYA, MAYA, "hello");
    await look();
    expect(composio.sent()[0].args.text).toBe("What do you need?\n\nReply with one of these:\n• Prices\n• Support");
    composio.dm(MAYA, MAYA, "prices");
    await look();
    expect(composio.sent()[1].args.text).toBe("Our prices start at $20.");
  });

  it("says why a reply didn't go out, without leaking links", async () => {
    const composio = fakeComposio({ tool: (slug) => (slug === "INSTAGRAM_SEND_TEXT_MESSAGE" ? "Failed (status 403): code=10; subcode=2534022; https://graph.instagram.com/x?access_token=TOKEN" : undefined) });
    connectVia();
    composio.dm(MAYA, MAYA, "hello");
    await look();
    const last = chats()[0].messages.at(-1)!;
    expect(last.deliveryError).toMatch(/isn't open for replies/);
    expect(JSON.stringify(readDb())).not.toContain("TOKEN");
    expect(conn().error).toBeUndefined();
  });

  it("recognises a reply that arrived although the connection broke", async () => {
    const composio = fakeComposio({ tool: (slug, args) => (slug === "INSTAGRAM_SEND_TEXT_MESSAGE" ? (composio.dm(MAYA, "me", String(args.text)), "Upstream closed the connection") : undefined) });
    connectVia();
    composio.dm(MAYA, MAYA, "hello");
    await look();
    expect(chats()[0].messages.at(-1)!.deliveryError).toMatch(/Upstream closed/);
    await look();
    expect(chats()[0]).toMatchObject({ status: "agent" });
    expect(chats()[0].messages.at(-1)).toMatchObject({ author: "automation", externalId: expect.stringContaining("ig-") });
    expect(chats()[0].messages.at(-1)!.deliveryError).toBeUndefined();
  });
});

describe("when a look fails", () => {
  it("one hiccup is no alarm, a refused key is, and a good look clears it", async () => {
    connectVia();
    fakeComposio({ http: () => new Response("bad gateway", { status: 502 }) });
    await look();
    expect(conn().error).toBeUndefined();
    await look();
    await look();
    expect(conn().error).toMatch(/Composio/);
    fakeComposio();
    await look();
    expect(conn().error).toBeUndefined();
    fakeComposio({ http: () => Response.json({ error: "Authorization required" }, { status: 401 }) });
    await look();
    expect(conn().error).toMatch(/doesn't accept this key/);
  });

  it("finds later what it missed", async () => {
    connectVia();
    fakeComposio({ http: () => new Response("bad gateway", { status: 502 }) });
    await look();
    const composio = fakeComposio();
    composio.dm(MAYA, MAYA, "hello?", { at: Date.now() - 10 * 60_000 });
    expect(await look()).toBe(1);
    expect(composio.sent()).toHaveLength(1);
  });
});

describe("how often we look", () => {
  const MIN = 60_000;
  const noon = Date.parse("2026-12-27T12:00:00Z");
  const at = (msAgo: number) => new Date(noon - msAgo).toISOString();

  it("is about every 2 minutes in a busy chat and 7 when it's quiet, on the free plan", () => {
    const c = link({ day: "2026-12-27", calls: 129 });
    expect(checkEvery({ ...c, activeAt: at(0) }, noon)).toBeLessThan(2 * MIN);
    expect(checkEvery({ ...c, activeAt: at(12 * MIN) }, noon)).toBe(3 * MIN);
    const quiet = checkEvery({ ...c, activeAt: at(300 * MIN) }, noon);
    expect(quiet).toBeGreaterThan(6 * MIN);
    expect(quiet).toBeLessThan(8 * MIN);
    // A bigger plan means quicker answers.
    expect(checkEvery({ ...c, monthlyCalls: 100_000, activeAt: at(0) }, noon)).toBe(30_000);
    // Nothing left today: slower, but it never stops.
    expect(checkEvery({ ...c, calls: 5000, activeAt: at(300 * MIN) }, noon)).toBe(30 * MIN);
  });

  it("stays near the monthly budget, even with someone writing every 20 minutes all day", () => {
    const c = link({ activeAt: at(0) });
    let calls = 0; // looks, and one reply to each message
    const start = Date.parse("2026-12-01T00:00:00Z");
    let last = 0;
    for (let t = start; t < start + 31 * 24 * 60 * MIN; t += 15_000) {
      const day = new Date(t).toISOString().slice(0, 10);
      if (c.day !== day) Object.assign(c, { day, calls: 0 });
      if ((t - start) % (20 * MIN) === 0) {
        c.activeAt = new Date(t).toISOString();
        c.calls++;
        calls++;
      }
      if (t - last < checkEvery(c, t)) continue;
      last = t;
      c.calls++;
      calls++;
    }
    expect(calls).toBeGreaterThan(6000);
    expect(calls).toBeLessThan(10_000);
  });

  it("only happens when Instagram is connected through Composio", () => {
    connect("instagram");
    expect(checkDue(readDb())).toBe(false);
    connectVia();
    expect(checkDue(readDb())).toBe(true);
  });
});
