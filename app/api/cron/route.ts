import { connection } from "next/server";
import { tick } from "@/lib/scheduler";

/** Runs the scheduler once (follow-ups, emails, backup). The server already does this every 15 s; this is for an outside timer. */
export async function GET() {
  await connection();
  return Response.json({ resumed: await tick() });
}
