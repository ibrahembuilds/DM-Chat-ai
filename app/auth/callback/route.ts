import { connection } from "next/server";
import { ChatGptError, finishSignIn } from "@/lib/ai/chatgpt";
import { connectPlan } from "@/lib/ai/connect";

/**
 * Where OpenAI sends the browser after "Continue with ChatGPT", when this app runs on the owner's own computer.
 * Open without a login: OpenAI goes to 127.0.0.1, where a login made on "localhost" doesn't count. Only the code of a
 * sign-in that was started inside the app, and not used yet, does anything here.
 */
export async function GET(req: Request) {
  await connection();
  let title = "You're signed in";
  let text = "You can close this tab and go back to DM AI CHAT.";
  try {
    connectPlan(await finishSignIn(req.url));
  } catch (err) {
    if (!(err instanceof ChatGptError)) throw err;
    title = "That didn't work";
    text = err.message;
  }
  const safe = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>${safe(title)}</title><body style="font:16px/1.5 system-ui;display:grid;place-content:center;min-height:90vh;padding:24px;text-align:center"><h1 style="font-size:20px;margin:0">${safe(title)}</h1><p style="max-width:26rem">${safe(text)}</p></body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } },
  );
}
