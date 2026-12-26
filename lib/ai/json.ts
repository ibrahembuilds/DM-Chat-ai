import { APICallError, generateText, NoObjectGeneratedError, NoOutputGeneratedError, Output, RetryError, type LanguageModel, type ModelMessage } from "ai";
import { z } from "zod";

// Answers that must fit a shape ("Build with AI", the agent coach), from any model.
//   1. Ask with the provider's own JSON-schema mode. Most models have it.
//   2. If the provider refuses that mode, or the answer doesn't fit, ask once more with the schema written in the prompt.

interface Ask<S extends z.ZodType> {
  model: LanguageModel;
  schema: S;
  instructions: string;
  messages: ModelMessage[];
  timeout?: number;
}

export async function generateJson<S extends z.ZodType>({ model, schema, instructions, messages, timeout = 120_000 }: Ask<S>): Promise<z.infer<S>> {
  try {
    const { output } = await generateText({ model, output: Output.object({ schema }), instructions, messages, timeout });
    return output as z.infer<S>;
  } catch (err) {
    if (NoObjectGeneratedError.isInstance(err)) {
      const close = readJsonAnswer(err.text ?? "", schema);
      if (close) return close.data;
    } else if (!NoOutputGeneratedError.isInstance(err) && !refusesSchemas(err)) throw err;
  }
  const { text } = await generateText({
    model,
    instructions: `${instructions}\n\nAnswer with one JSON object and nothing else: no explanation, no code fence. Include every field, with null where you have nothing. It must fit this JSON Schema:\n${JSON.stringify(z.toJSONSchema(schema))}`,
    messages,
    timeout,
  });
  const answer = readJsonAnswer(text, schema);
  if (!answer) throw new Error("The AI's answer couldn't be read. Try again, or pick a stronger model.");
  return answer.data;
}

/** The request itself was turned down, but not because of the key (401, 403), credit (402) or too many requests (429). */
function refusesSchemas(err: unknown) {
  const e = RetryError.isInstance(err) ? err.lastError : err;
  return APICallError.isInstance(e) && [400, 404, 415, 422, 501].includes(e.statusCode ?? 0);
}

/** Finds the JSON in an answer, even with a code fence or a sentence around it, and fills in fields that were left out. */
export function readJsonAnswer<S extends z.ZodType>(text: string, schema: S): { data: z.infer<S> } | null {
  let data: unknown;
  try {
    data = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch {
    return null;
  }
  let r = schema.safeParse(data);
  if (!r.success) {
    // Small models drop empty fields instead of writing null.
    for (const { path } of r.error.issues) {
      const parent = path.slice(0, -1).reduce<unknown>((at, k) => (at as Record<PropertyKey, unknown> | undefined)?.[k], data);
      const key = path.at(-1);
      if (parent && typeof parent === "object" && key !== undefined && !(key in parent)) (parent as Record<PropertyKey, unknown>)[key] = null;
    }
    r = schema.safeParse(data);
  }
  return r.success ? { data: r.data } : null;
}
