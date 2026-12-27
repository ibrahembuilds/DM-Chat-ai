import { createOpenAI } from "@ai-sdk/openai";
import { defaultSettingsMiddleware, wrapLanguageModel, type LanguageModel } from "ai";
import { ChatGptError, pausePlan, planState, planToken, resumePlan, SIGN_IN_AGAIN } from "./chatgpt";

// Asking a model on the owner's ChatGPT plan. It is OpenAI's normal Responses API with stricter rules: answers must be
// streamed and not stored, tools must sit in a group, and many settings are refused. planFetch() turns an ordinary
// request into one that fits and reads the stream to the end, so the rest of the app doesn't notice the difference.
// Rules: https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations

const API = "https://api.openai.com/v1";
const TOOL_GROUP = "app";
export const LIMIT_REACHED = "Your ChatGPT usage limit is reached. Check it in ChatGPT → Settings → Usage, or put your agents on another AI.";

export function planModel(accountId: string, modelId: string): LanguageModel {
  const openai = createOpenAI({ apiKey: "signed-in-with-chatgpt", baseURL: API, fetch: planFetch(accountId) });
  // store: false makes the AI SDK send earlier steps in full instead of pointing at answers OpenAI didn't keep.
  return wrapLanguageModel({ model: openai.responses(modelId), middleware: defaultSettingsMiddleware({ settings: { providerOptions: { openai: { store: false } } } }) });
}

type Item = Record<string, unknown> & { type?: string; role?: string };
type Body = Record<string, unknown> & { input?: Item[]; tools?: Item[] };

/** Everything the plan accepts. Settings that aren't here (temperature, max_output_tokens…) would get the request refused. */
const ACCEPTED = ["model", "instructions", "text", "reasoning", "include", "tool_choice", "parallel_tool_calls"];

export function planRequest(asked: Body): Body {
  const functions = (asked.tools ?? []).filter((t) => t.type === "function");
  const other = (asked.tools ?? []).filter((t) => t.type !== "function");
  const tools = [...(functions.length ? [{ type: "namespace", name: TOOL_GROUP, description: "What you can do in this app.", tools: functions }] : []), ...other];
  return {
    ...Object.fromEntries(ACCEPTED.filter((k) => asked[k] !== undefined).map((k) => [k, asked[k]])),
    input: (asked.input ?? []).map((i) => (i.role === "system" ? { ...i, role: "developer" } : i.type === "function_call" ? { namespace: TOOL_GROUP, ...i } : i)),
    ...(tools.length && { tools }),
    store: false,
    stream: true,
  };
}

function planFetch(accountId: string): typeof fetch {
  return async (_url, init) => {
    if (planState(accountId) === "limit") throw new ChatGptError(LIMIT_REACHED);
    const body = JSON.stringify(planRequest(JSON.parse(String(init?.body))));
    const send = (token: string) =>
      fetch(`${API}/responses`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "text/event-stream" },
        body,
        signal: init?.signal,
      });
    const token = await planToken(accountId);
    let res = await send(token);
    if (res.status === 401) res = await send(await planToken(accountId, token));
    if (!res.ok) return refused(accountId, res.status, await res.text().catch(() => ""));

    const answer = readStream(
      await res.text().catch((err) => {
        if (init?.signal?.aborted) throw err;
        return "";
      }),
    );
    if ("error" in answer) return refused(accountId, answer.error.code === "rate_limit_exceeded" ? 429 : 500, JSON.stringify(answer));
    resumePlan(accountId);
    return Response.json(answer.response);
  };
}

type Problem = { code?: string | null; message?: string };
type Event = { type?: string; item?: unknown; response?: { output?: unknown[]; error?: Problem | null }; error?: Problem } & Problem;

/** The finished answer in a stream of events. Only "response.completed" counts, or "incomplete" for one that got too long. */
export function readStream(stream: string): { response: object } | { error: Problem } {
  const items: unknown[] = [];
  for (const block of stream.split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("\n");
    if (!data || data === "[DONE]") continue;
    let e: Event;
    try {
      e = JSON.parse(data) as Event;
    } catch {
      continue;
    }
    if (e.type === "response.output_item.done") items.push(e.item);
    if (e.type === "error") return { error: e.error ?? { code: e.code, message: e.message } };
    if (e.type === "response.failed") return { error: e.response?.error ?? { message: "The answer failed." } };
    // Answers that aren't stored can end with an empty list. The parts came before it.
    if (e.type === "response.completed" || e.type === "response.incomplete") return { response: { ...e.response, output: e.response?.output?.length ? e.response.output : items } };
  }
  return { error: { message: "The answer stopped halfway." } };
}

/** Turns a refusal into words the owner can act on, or into an ordinary error answer when trying again may help. */
function refused(accountId: string, status: number, text: string): Response {
  let code = "";
  let said = "";
  try {
    const b = JSON.parse(text) as { error?: Problem; detail?: unknown };
    code = b.error?.code ?? "";
    said = b.error?.message ?? (typeof b.detail === "string" ? b.detail : "");
  } catch {}
  said = said.slice(0, 160);
  if (code === "subscription_sharing_usage_limit_exceeded") {
    pausePlan(accountId);
    throw new ChatGptError(LIMIT_REACHED);
  }
  if (code === "subscription_sharing_user_not_eligible") throw new ChatGptError("This ChatGPT account or workspace can't be used by other apps. It needs a Go, Plus, Pro or Business plan that allows it.");
  if (status === 401) throw new ChatGptError(SIGN_IN_AGAIN);
  if (status === 403) throw new ChatGptError(`ChatGPT refused this.${said ? ` (${said})` : ""}`);
  if (code === "subscription_sharing_usage_unavailable" || code === "subscription_sharing_user_unavailable") status = 503;
  return Response.json({ error: { message: said || `ChatGPT answered with an error (${status}).`, code: code || null } }, { status });
}

/** The models this account can use, in OpenAI's own order. */
export async function planModels(accountId: string): Promise<{ id: string; name: string }[]> {
  const ask = async (token: string) => fetch(`${API}/models`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  const token = await planToken(accountId);
  let res = await ask(token);
  if (res.status === 401) res = await ask(await planToken(accountId, token));
  const text = await res.text();
  if (!res.ok) {
    refused(accountId, res.status, text);
    throw new Error(`ChatGPT answered with an error (${res.status}).`);
  }
  const { models = [] } = JSON.parse(text) as { models?: { slug: string; display_name?: string; visibility?: string }[] };
  return models.filter((m) => m.visibility === "list").map((m) => ({ id: m.slug, name: m.display_name || m.slug }));
}
