import { emptyContact, validFor } from "@/lib/contacts";
import { invalidJson, readJson } from "@/lib/http";
import { renderTemplate } from "@/lib/email/render";
import { EmailError, sendEmail } from "@/lib/email/send";
import { transact } from "@/lib/store";
import { GoogleError } from "@/lib/booking/google";

/** "Send test email": proves the chosen email service works, using a template if one is given. */
export async function POST(req: Request) {
  const body = await readJson<{ to?: string; templateId?: string }>(req);
  if (!body) return invalidJson();
  const to = String(body.to ?? "").trim();
  if (!validFor("email", to)) return Response.json({ error: "Type the email address to send the test to." }, { status: 400 });
  try {
    await transact(async (db) => {
      const tpl = db.templates.find((t) => t.id === body.templateId);
      const contact = emptyContact({ name: "Test", email: to, fields: { goal: "a sample goal" } });
      const r = tpl
        ? renderTemplate(tpl, { contact, business: db.settings.businessName, footer: { address: db.email.address, unsubscribeUrl: "#" } })
        : { subject: `Test email from ${db.settings.businessName}`, html: "<p>It works! Your emails will go out like this one.</p>", text: "It works! Your emails will go out like this one." };
      await sendEmail(db, { to, ...r, subject: `[Test] ${r.subject}` });
    });
    return Response.json({ ok: true });
  } catch (err) {
    const message = err instanceof EmailError || err instanceof GoogleError ? err.message : "Couldn't send the test email.";
    return Response.json({ error: message }, { status: 400 });
  }
}
