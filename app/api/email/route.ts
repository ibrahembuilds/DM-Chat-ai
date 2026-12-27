import { connection } from "next/server";
import { rememberSite } from "@/lib/booking/server";
import { invalidJson, readJson } from "@/lib/http";
import { publicEmail } from "@/lib/email/public";
import { readDb, updateDb } from "@/lib/store";
import type { EmailConfig, EmailProvider } from "@/lib/types";

const PROVIDERS: EmailProvider[] = ["gmail", "resend", "brevo", "smtp"];
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);

/** Email settings, without keys or passwords. */
export async function GET() {
  await connection();
  return Response.json(publicEmail(readDb()));
}

/** Save email settings. Keys and passwords are only replaced when a new one is sent. */
export async function PUT(req: Request) {
  const body = await readJson<Partial<EmailConfig> & { smtp?: Partial<EmailConfig["smtp"]> }>(req);
  if (!body) return invalidJson();
  const view = updateDb((db) => {
    rememberSite(db, req);
    const e = db.email;
    if (body.provider && PROVIDERS.includes(body.provider)) e.provider = body.provider;
    for (const k of ["fromName", "fromEmail", "replyTo", "address"] as const) {
      const v = str(body[k], k === "address" ? 300 : 200);
      if (v !== undefined) e[k] = v;
    }
    if (typeof body.tracking === "boolean") e.tracking = body.tracking;
    if (typeof body.dailyLimit === "number" && Number.isFinite(body.dailyLimit)) e.dailyLimit = Math.min(50_000, Math.max(1, Math.round(body.dailyLimit)));
    const resend = str(body.resendKey, 300);
    if (resend) e.resendKey = resend;
    const brevo = str(body.brevoKey, 300);
    if (brevo) e.brevoKey = brevo;
    if (body.smtp) {
      const s = body.smtp;
      if (str(s.host) !== undefined) e.smtp.host = str(s.host)!;
      if (typeof s.port === "number" && s.port > 0 && s.port < 65536) e.smtp.port = Math.round(s.port);
      if (typeof s.secure === "boolean") e.smtp.secure = s.secure;
      if (str(s.user) !== undefined) e.smtp.user = str(s.user)!;
      if (str(s.pass)) e.smtp.pass = str(s.pass)!;
    }
    return publicEmail(db);
  });
  return Response.json(view);
}
