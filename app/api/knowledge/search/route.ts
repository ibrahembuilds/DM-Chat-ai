import { connection } from "next/server";
import { cachedJson } from "@/lib/http";
import { libraryLanguages, searchKnowledge } from "@/lib/knowledge/search";
import { detectLanguage } from "@/lib/knowledge/text";

/** "Try a question": the passages an agent (or, with no agentId, the whole library) would get. */
export async function GET(req: Request) {
  await connection();
  return cachedJson(req, () => {
    const p = new URL(req.url).searchParams;
    const q = p.get("q") ?? "";
    const agentId = p.get("agentId") || undefined;
    return { passages: searchKnowledge(q, { agentId }), languages: libraryLanguages(agentId), queryLanguage: q.trim() ? detectLanguage(q) : null };
  });
}
