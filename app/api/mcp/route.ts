import { connection } from "next/server";
import { siteOrigin } from "@/lib/booking/server";
import { invalidJson, isLocalAddress, publicOrigin, readJson } from "@/lib/http";
import { ACCESS, createKey, mcpView, removeConnection, type Access } from "@/lib/mcp/access";
import { resourceOf } from "@/lib/mcp/oauth";
import { readDb } from "@/lib/store";

// Settings → Claude & ChatGPT: the address to connect to, who's connected, and access keys.

const view = (req: Request) => {
  // Tokens are for the address the app is reached on. Opened on localhost, show the public one if there is one.
  const here = publicOrigin(req);
  const origin = isLocalAddress(here) ? siteOrigin(readDb(), req) : here;
  return { url: resourceOf(origin), online: origin.startsWith("https://") && !isLocalAddress(origin), ...mcpView() };
};

export async function GET(req: Request) {
  await connection();
  return Response.json(view(req));
}

/** Makes an access key. The answer is the only place it's ever shown. */
export async function POST(req: Request) {
  const body = await readJson<{ name?: string; access?: Access }>(req);
  if (!body) return invalidJson();
  if (!body.access || !ACCESS.includes(body.access)) return Response.json({ error: "Pick what the key may do." }, { status: 400 });
  try {
    const { key } = createKey(String(body.name ?? ""), body.access);
    return Response.json({ ...view(req), key });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Couldn't make a key." }, { status: 400 });
  }
}

/** Disconnects an app or key. It stops working right away. */
export async function DELETE(req: Request) {
  removeConnection(new URL(req.url).searchParams.get("id") ?? "");
  return Response.json(view(req));
}
