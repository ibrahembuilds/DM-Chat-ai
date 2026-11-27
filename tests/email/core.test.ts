import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyContact } from "@/lib/contacts";
import { __resetGoogleCache } from "@/lib/booking/google";
import { sign, unsubscribeContact, unsubscribeUrl, verify } from "@/lib/email/links";
import { renderTemplate } from "@/lib/email/render";
import { canEmail, EmailError, emailReady, sendEmail } from "@/lib/email/send";
import { readDb } from "@/lib/store";
import type { Db, EmailTemplate } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

const smtpSent: unknown[] = [];
vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail: async (m: unknown) => (smtpSent.push(m), { messageId: "<smtp-1>" }) }) },
}));

let db: Db;
let calls: { url: string; headers: Record<string, string>; body: string }[];
beforeEach(() => {
  useTempDataDir();
  __resetGoogleCache();
  db = structuredClone(readDb());
  db.settings.booking.siteUrl = "https://chat.example.com";
  db.email = { ...db.email, fromName: "Peak Form", fromEmail: "hi@peakform.com", address: "1 Main St, Dubai" };
  calls = [];
  smtpSent.length = 0;
  vi.stubGlobal("fetch", async (u: string, init: RequestInit = {}) => {
    calls.push({ url: String(u), headers: (init.headers ?? {}) as Record<string, string>, body: String(init.body ?? "") });
    if (String(u).includes("/token")) return new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }));
    return new Response(JSON.stringify({ id: "msg-1", messageId: "<b-1>" }));
  });
});
afterEach(() => vi.unstubAllGlobals());

const jess = () => emptyContact({ id: "c1", name: "Jess", email: "jess@example.com", fields: { goal: "Get strong" } });
const tpl: EmailTemplate = {
  id: "t1",
  name: "Welcome",
  subject: "Hi {name}",
  preview: "About {goal}",
  blocks: [
    { id: "h", type: "heading", text: "Welcome {name}" },
    { id: "t", type: "text", text: "Your goal: {goal}\n<script>alert(1)</script>" },
    { id: "b", type: "button", text: "Book", url: "https://cal.example.com/{email}" },
  ],
  updatedAt: "",
};

describe("templates", () => {
  it("fills placeholders, escapes text and makes a plain-text version", () => {
    const r = renderTemplate(tpl, { contact: jess(), business: "Peak Form" });
    expect(r.subject).toBe("Hi Jess");
    expect(r.html).toContain("Welcome Jess");
    expect(r.html).toContain("Your goal: Get strong<br>");
    expect(r.html).not.toContain("<script>");
    expect(r.html).toContain('href="https://cal.example.com/jess@example.com"');
    expect(r.text).toContain("Book: https://cal.example.com/jess@example.com");
  });

  it("bulk emails get the address and an unsubscribe link", () => {
    const r = renderTemplate(tpl, { contact: jess(), business: "Peak Form", footer: { address: "1 Main St", unsubscribeUrl: "https://x/u/abc" } });
    expect(r.html).toContain("1 Main St");
    expect(r.html).toContain('href="https://x/u/abc"');
    expect(r.text).toContain("Unsubscribe: https://x/u/abc");
  });
});

describe("signed links", () => {
  it("verifies its own links and rejects changed ones", () => {
    const token = sign(db, "u:c1");
    expect(verify(db, token)).toBe("u:c1");
    expect(verify(db, token.replace(/.$/, (c) => (c === "a" ? "b" : "a")))).toBeNull();
    expect(verify(db, sign({ ...db, secret: "other" }, "u:c1"))).toBeNull();
  });

  it("an unsubscribe link marks the contact", () => {
    db.contacts.push(jess());
    const url = unsubscribeUrl(db, "c1");
    expect(url.startsWith("https://chat.example.com/u/")).toBe(true);
    expect(unsubscribeContact(db, url.split("/u/")[1])).toMatchObject({ email: "jess@example.com" });
    expect(db.contacts.find((c) => c.id === "c1")?.emailStatus).toBe("unsubscribed");
    expect(unsubscribeContact(db, "forged.token")).toBeNull();
  });
});

describe("sending", () => {
  const mail = { to: "jess@example.com", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };

  it("Resend", async () => {
    db.email = { ...db.email, provider: "resend", resendKey: "re_123" };
    expect(emailReady(db)).toBe(true);
    await sendEmail(db, mail);
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    expect(calls[0].headers.authorization).toBe("Bearer re_123");
    expect(JSON.parse(calls[0].body)).toMatchObject({ from: "Peak Form <hi@peakform.com>", to: ["jess@example.com"], subject: "Hi" });
  });

  it("Brevo", async () => {
    db.email = { ...db.email, provider: "brevo", brevoKey: "xkeysib" };
    await sendEmail(db, mail);
    expect(calls[0].url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(calls[0].headers["api-key"]).toBe("xkeysib");
    expect(JSON.parse(calls[0].body)).toMatchObject({ sender: { name: "Peak Form", email: "hi@peakform.com" }, to: [{ email: "jess@example.com" }], htmlContent: "<p>Hi</p>" });
  });

  it("SMTP", async () => {
    db.email = { ...db.email, provider: "smtp", smtp: { host: "smtp.example.com", port: 587, secure: false, user: "u", pass: "p" } };
    await sendEmail(db, mail);
    expect(smtpSent[0]).toMatchObject({ from: '"Peak Form" <hi@peakform.com>', to: "jess@example.com", subject: "Hi" });
  });

  it("Gmail, through the connected account", async () => {
    db.google = { clientId: "cid", clientSecret: "s", refreshToken: "rt", email: "owner@gmail.com", calendarId: "primary" };
    await sendEmail(db, mail);
    expect(calls.some((c) => c.url.includes("gmail.googleapis.com"))).toBe(true);
  });

  it("says what's missing when the provider isn't set up", async () => {
    expect(emailReady(db)).toBe(false);
    await expect(sendEmail(db, mail)).rejects.toThrow("Connect Google in Settings, or choose another email service.");
    db.email.provider = "resend";
    await expect(sendEmail(db, mail)).rejects.toBeInstanceOf(EmailError);
  });

  it("bulk email: unsubscribe headers, skips unsubscribed people, respects the daily limit", async () => {
    db.email = { ...db.email, provider: "resend", resendKey: "re_123", dailyLimit: 2 };
    await sendEmail(db, { ...mail, unsubscribeUrl: "https://x/u/abc" }, { bulk: true });
    const headers = JSON.parse(calls[0].body).headers;
    expect(headers["List-Unsubscribe"]).toBe("<https://x/u/abc>");
    expect(headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    await sendEmail(db, mail, { bulk: true });
    await expect(sendEmail(db, mail, { bulk: true })).rejects.toThrow(/daily limit/);
    expect(db.emailLog).toHaveLength(2);

    const c = jess();
    expect(canEmail(c, true)).toBe(true);
    expect(canEmail({ ...c, emailStatus: "unsubscribed" }, true)).toBe(false);
    expect(canEmail({ ...c, emailStatus: "unsubscribed" }, false)).toBe(true);
    expect(canEmail({ ...c, email: "nope" }, false)).toBe(false);
  });
});

describe("what the browser may see", () => {
  it("email settings never include keys or the SMTP password", async () => {
    const { publicEmail } = await import("@/lib/email/public");
    db.email = { ...db.email, resendKey: "re_SECRET", brevoKey: "xkeysib-SECRET", smtp: { host: "h", port: 587, secure: false, user: "u", pass: "PASS-SECRET" } };
    const json = JSON.stringify(publicEmail(db));
    expect(json).not.toMatch(/SECRET/);
    expect(JSON.parse(json)).toMatchObject({ hasResendKey: true, hasBrevoKey: true, hasSmtpPass: true });
  });
});
