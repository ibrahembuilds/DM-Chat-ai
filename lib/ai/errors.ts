import { APICallError, RetryError } from "ai";

/** What went wrong with an AI call, in words an owner can act on, plus the provider's own message. */
export function aiErrorText(err: unknown): string {
  const e = RetryError.isInstance(err) ? (err.lastError ?? err) : err;
  const raw = e instanceof Error ? e.message : String(e);
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError" || /timed? ?out|aborted/i.test(raw))) {
    return "The AI took too long to answer. Try again, or pick a faster model.";
  }
  const said = raw.length > 200 ? `${raw.slice(0, 197)}…` : raw;
  if (!APICallError.isInstance(e)) {
    return /fetch failed|ECONNREFUSED|ENOTFOUND|cannot connect/i.test(raw) ? "Couldn't reach the AI provider. Check the address and your internet connection." : said;
  }
  switch (e.statusCode) {
    case undefined:
      return "Couldn't reach the AI provider. Check the address and your internet connection.";
    case 401:
    case 403:
      return `The AI provider didn't accept the key. Check it in Settings → AI. (${said})`;
    case 402:
      return `Your AI account is out of credit. Add credit with the provider, then try again. (${said})`;
    case 404:
      return `This model isn't available to your account. Pick another one. (${said})`;
    case 429:
      return `The AI provider says: too many requests, or no credit left. (${said})`;
  }
  return e.statusCode >= 500 ? `The AI provider is having problems right now. (${said})` : said;
}
