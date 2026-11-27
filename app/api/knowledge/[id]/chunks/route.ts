import { connection } from "next/server";
import { cachedJson } from "@/lib/http";
import { readKnowledge } from "@/lib/knowledge/store";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  await connection();
  const { id } = await ctx.params;
  return cachedJson(req, () => readKnowledge().chunks.filter((c) => c.sourceId === id).map(({ id, title, url, text }) => ({ id, title, url, text })));
}
