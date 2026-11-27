import { connection } from "next/server";
import { unsubscribeContact, verify } from "@/lib/email/links";
import { readDb, updateDb } from "@/lib/store";

type Ctx = { params: Promise<{ token: string }> };

/** Who this unsubscribe link is for (the email is partly hidden). */
export async function GET(_req: Request, ctx: Ctx) {
  await connection();
  const db = readDb();
  const payload = verify(db, (await ctx.params).token);
  const contact = payload?.startsWith("u:") ? db.contacts.find((c) => c.id === payload.slice(2)) : undefined;
  if (!contact) return Response.json({ error: "This link isn't valid." }, { status: 404 });
  const [user, domain] = contact.email.split("@");
  return Response.json({ business: db.settings.businessName, email: `${user.slice(0, 2)}…@${domain}`, unsubscribed: contact.emailStatus === "unsubscribed" });
}

/** Unsubscribe. Also handles email apps' one-click unsubscribe (List-Unsubscribe-Post). */
export async function POST(_req: Request, ctx: Ctx) {
  const { token } = await ctx.params;
  const contact = updateDb((db) => unsubscribeContact(db, token));
  if (!contact) return Response.json({ error: "This link isn't valid." }, { status: 404 });
  return Response.json({ ok: true });
}
