import { connection } from "next/server";
import { ChatGptError, finishSignIn, signedOutAccounts, signInResult, startSignIn } from "@/lib/ai/chatgpt";
import { checkProvider, connectPlan } from "@/lib/ai/connect";
import { invalidJson, publicOrigin, readJson } from "@/lib/http";

// "Continue with ChatGPT" in Settings → AI. How it works: lib/ai/chatgpt.ts.

/** Accounts that signed in here before. With ?state= also what became of that sign-in, for the tab that waits for it. */
export async function GET(req: Request) {
  await connection();
  const state = new URL(req.url).searchParams.get("state");
  return Response.json({ saved: signedOutAccounts().map((a) => ({ id: a.id, email: a.email })), result: state ? signInResult(state) : null });
}

/** Without `address`: starts a sign-in (`id` for an account that's already here). With it: finishes one. */
export async function POST(req: Request) {
  const body = await readJson<{ id?: string; address?: string }>(req);
  if (!body) return invalidJson();
  try {
    if (typeof body.address !== "string") return Response.json(startSignIn(publicOrigin(req), body.id));
    const provider = connectPlan(await finishSignIn(body.address));
    const check = await checkProvider(provider);
    return Response.json({ id: provider.id, models: check.ok ? check.models : [] });
  } catch (err) {
    if (err instanceof ChatGptError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
