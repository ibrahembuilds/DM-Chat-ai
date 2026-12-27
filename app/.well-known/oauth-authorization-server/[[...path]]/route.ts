import { connection } from "next/server";
import { publicOrigin } from "@/lib/http";
import { signInMetadata } from "@/lib/mcp/oauth";

/** Tells Claude, ChatGPT and other apps how signing in works here. */
export async function GET(req: Request) {
  await connection();
  return Response.json(signInMetadata(publicOrigin(req)), { headers: { "Cache-Control": "no-store" } });
}
