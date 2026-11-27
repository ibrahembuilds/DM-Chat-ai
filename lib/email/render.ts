import { fillTemplate } from "../template";
import type { Contact, EmailTemplate } from "../types";

// Turns a template (blocks) into an email: subject, HTML that works in every inbox (tables, inline styles), and plain text.
// No server-only code here: the template editor uses it for the live preview.

export type RenderContext = {
  contact: Contact;
  business: string;
  /** Bulk email only: your address and the person's unsubscribe link. */
  footer?: { address: string; unsubscribeUrl: string };
  /** Campaigns: rewrite links to count clicks, and add an open pixel. */
  track?: { link: (url: string) => string; pixel: string };
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
// Only real web or mailto links (a bare "https://" placeholder is left out).
const safeUrl = (u: string) => (/^(https?:\/\/[^\s/]+|mailto:\S+)/i.test(u.trim()) ? u.trim() : "");

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function renderTemplate(t: EmailTemplate, ctx: RenderContext) {
  const fill = (s: string) => fillTemplate(s, ctx.contact, undefined, { business: ctx.business });
  const link = (u: string) => (ctx.track ? ctx.track.link(u) : u);
  const html: string[] = [];
  const text: string[] = [];

  for (const b of t.blocks) {
    if (b.type === "heading") {
      const v = fill(b.text);
      html.push(`<h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;font-weight:700;color:#0a0a0a">${esc(v)}</h1>`);
      text.push(v.toUpperCase());
    } else if (b.type === "text") {
      const v = fill(b.text);
      html.push(`<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#27272a">${esc(v).replace(/\n/g, "<br>")}</p>`);
      text.push(v);
    } else if (b.type === "button") {
      const url = safeUrl(fill(b.url));
      if (!url) continue;
      const v = fill(b.text);
      html.push(
        `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="border-radius:8px;background:#0a0a0a"><a href="${esc(link(url))}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none">${esc(v)}</a></td></tr></table>`,
      );
      text.push(`${v}: ${url}`);
    } else if (b.type === "image") {
      const url = safeUrl(fill(b.url));
      if (!url) continue;
      html.push(`<img src="${esc(url)}" alt="${esc(fill(b.alt))}" width="536" style="display:block;max-width:100%;height:auto;margin:0 0 16px;border-radius:8px">`);
    } else {
      html.push(`<hr style="border:none;border-top:1px solid #e4e4e7;margin:24px 0">`);
      text.push("—");
    }
  }

  const footer = ctx.footer
    ? `<p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#71717a">${esc(ctx.business)}${ctx.footer.address ? ` · ${esc(ctx.footer.address)}` : ""}<br><a href="${esc(ctx.footer.unsubscribeUrl)}" style="color:#71717a">Unsubscribe</a></p>`
    : "";
  if (ctx.footer) text.push("", `${ctx.business}${ctx.footer.address ? ` · ${ctx.footer.address}` : ""}`, `Unsubscribe: ${ctx.footer.unsubscribeUrl}`);

  const preview = fill(t.preview || "");
  const body = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(fill(t.subject))}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:${FONT}">
${preview ? `<div style="display:none;max-height:0;overflow:hidden">${esc(preview)}</div>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px"><tr><td dir="auto" style="padding:32px">
${html.join("\n")}
${footer}
</td></tr></table>
</td></tr></table>
${ctx.track ? `<img src="${esc(ctx.track.pixel)}" width="1" height="1" alt="" style="display:block;border:0">` : ""}
</body></html>`;

  return { subject: fill(t.subject), html: body, text: text.join("\n\n") };
}
