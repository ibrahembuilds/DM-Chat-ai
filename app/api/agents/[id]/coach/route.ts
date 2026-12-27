import { aiErrorText } from "@/lib/ai/errors";
import { coachAgent } from "@/lib/ai/coach";
import { readDb } from "@/lib/store";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const db = readDb();
  const agent = db.agents.find((a) => a.id === id);
  if (!agent) return Response.json({ error: "Agent not found" }, { status: 404 });
  try {
    return Response.json(await coachAgent(db, agent));
  } catch (err) {
    return Response.json({ error: `The coach couldn't run: ${aiErrorText(err)}` }, { status: 502 });
  }
}
