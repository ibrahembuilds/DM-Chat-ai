import { connection } from "next/server";
import { cachedJson } from "@/lib/http";
import { readDb } from "@/lib/store";
import type { Status } from "@/lib/types";

/**
 * Inbox list. Filtering and the limit happen here so the browser only downloads what it shows.
 * ?status=needs_you|agent|done  ?q=search  ?limit=300 (0 = counts only)
 */
export async function GET(req: Request) {
  await connection();
  return cachedJson(req, () => {
    const p = new URL(req.url).searchParams;
    const status = p.get("status") as Status | null;
    const q = p.get("q")?.toLowerCase().trim();
    const limit = Math.min(Number(p.get("limit") ?? 300), 1000);
    const all = readDb().conversations;
    const counts = { all: all.length, needs_you: 0, agent: 0, done: 0 };
    for (const c of all) counts[c.status] += 1;
    const items = all
      .filter((c) => (!status || c.status === status) && (!q || c.customer.toLowerCase().includes(q)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map(({ messages, ...c }) => ({ ...c, last: messages.at(-1) ?? null }));
    return { items, counts };
  });
}
