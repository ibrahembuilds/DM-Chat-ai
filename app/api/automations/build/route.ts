import { aiErrorText } from "@/lib/ai/errors";
import { buildAutomations, type BuilderTurn } from "@/lib/ai/builder";
import { readDb } from "@/lib/store";
import { invalidJson, readJson } from "@/lib/http";

/** "Build with AI": turns a plain-language request into automations the user can review and save. */
export async function POST(req: Request) {
  const body = await readJson<{ turns: BuilderTurn[] }>(req);
  if (!body) return invalidJson();
  const { turns } = body;
  if (!turns?.some((t) => t.role === "user" && t.text.trim())) {
    return Response.json({ error: "Describe the automation you want." }, { status: 400 });
  }
  try {
    return Response.json(await buildAutomations(readDb(), turns.slice(-12)));
  } catch (err) {
    return Response.json({ error: `The builder couldn't finish: ${aiErrorText(err)}` }, { status: 502 });
  }
}
