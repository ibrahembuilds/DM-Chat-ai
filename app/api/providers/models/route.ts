import { connection } from "next/server";
import { checkProvider } from "@/lib/ai/connect";
import { readDb } from "@/lib/store";

/** The models a saved provider's key can use right now, straight from the provider. ?id=<provider> */
export async function GET(req: Request) {
  await connection();
  const id = new URL(req.url).searchParams.get("id");
  const provider = readDb().providers.find((p) => p.id === id);
  if (!provider) return Response.json({ error: "Provider not found." }, { status: 404 });
  const check = await checkProvider(provider);
  return check.ok ? Response.json({ models: check.models }) : Response.json({ error: check.error }, { status: 502 });
}
