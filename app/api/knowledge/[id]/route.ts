import { connection } from "next/server";
import { cachedJson } from "@/lib/http";
import { readKnowledge } from "@/lib/knowledge/store";

type Ctx = { params: Promise<{ id: string }> };

/** One source, including pasted text (the list endpoint leaves text out). */
export async function GET(req: Request, ctx: Ctx) {
  await connection();
  const { id } = await ctx.params;
  const s = readKnowledge().sources.find((x) => x.id === id);
  if (!s) return Response.json({ error: "Source not found." }, { status: 404 });
  return cachedJson(req, () => s);
}
