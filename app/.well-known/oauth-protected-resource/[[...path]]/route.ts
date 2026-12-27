import { connection } from "next/server";
import { publicOrigin } from "@/lib/http";
import { resourceMetadata } from "@/lib/mcp/oauth";

/** Tells Claude, ChatGPT and other apps where to sign in for /mcp. They read it with or without "/mcp" at the end. */
export async function GET(req: Request) {
  await connection();
  return Response.json(resourceMetadata(publicOrigin(req)), { headers: { "Cache-Control": "no-store" } });
}
