import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { generateJson, readJsonAnswer } from "@/lib/ai/json";
import { languageModel } from "@/lib/ai/providers";
import type { ProviderKind } from "@/lib/types";

const schema = z.object({ reply: z.string(), steps: z.array(z.object({ type: z.string(), tag: z.string().nullable() })) });
const good = { reply: "Done", steps: [{ type: "tag", tag: "lead" }] };

interface Body {
  response_format?: { type: string; json_schema?: { schema: { properties: object } } };
  messages: { role: string; content: string }[];
}

/** Answers each call with the next item: text from the model, or an error status. */
function provider(...answers: (string | number)[]) {
  const calls: Body[] = [];
  vi.stubGlobal("fetch", async (_: unknown, init: RequestInit) => {
    calls.push(JSON.parse(String(init.body)));
    const a = answers[calls.length - 1];
    if (typeof a === "number") return Response.json({ error: { message: "refused" } }, { status: a });
    return Response.json({ id: "1", object: "chat.completion", created: 1, model: "m", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: a } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
  });
  return calls;
}
const ask = (kind: ProviderKind = "compatible") =>
  generateJson({ model: languageModel({ id: "p", kind, name: "x", apiKey: "k", baseURL: "https://ai.test/v1" }, "m"), schema, instructions: "Build it.", messages: [{ role: "user", content: "go" }] });

afterEach(() => vi.unstubAllGlobals());

describe("answers that must fit a shape", () => {
  it.each(["openrouter", "compatible"] as const)("sends the fields to %s, not just “answer in JSON”", async (kind) => {
    const calls = provider(JSON.stringify(good));
    expect(await ask(kind)).toEqual(good);
    expect(calls).toHaveLength(1);
    expect(Object.keys(calls[0].response_format?.json_schema?.schema.properties ?? {})).toEqual(["reply", "steps"]);
  });

  it("asks again with the schema in the prompt when the provider refuses that mode", async () => {
    const calls = provider(400, "Here you go:\n```json\n" + JSON.stringify(good) + "\n```");
    expect(await ask()).toEqual(good);
    expect(calls[1].response_format).toBeUndefined();
    expect(JSON.stringify(calls[1].messages)).toContain("JSON Schema");
  });

  it("asks again when the answer isn't usable, and says so in plain words if that fails too", async () => {
    provider("Sure, I'd love to help!", "Still no JSON");
    await expect(ask()).rejects.toThrow(/couldn't be read/);
  });

  it("doesn't ask twice when the key is wrong", async () => {
    const calls = provider(401);
    await expect(ask()).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });

  it("fills in empty fields that small models leave out, but never invents required ones", () => {
    expect(readJsonAnswer('{"reply":"Hi","steps":[{"type":"human"}]}', schema)?.data.steps[0]).toEqual({ type: "human", tag: null });
    expect(readJsonAnswer('{"steps":[]}', schema)).toBeNull();
    expect(readJsonAnswer("no json here", schema)).toBeNull();
  });
});
