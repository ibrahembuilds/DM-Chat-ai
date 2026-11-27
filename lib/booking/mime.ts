// Builds an email in the format Gmail's API wants: an RFC 2822 message, base64url-encoded.

/** `from` shows a business name next to the connected Gmail address (Gmail always sends as that address). */
export type Mail = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  from?: { name: string; email: string };
  replyTo?: string;
  /** Extra headers, e.g. List-Unsubscribe, In-Reply-To, References. */
  headers?: Record<string, string>;
};

/** Header values can't contain line breaks (that would let someone add headers like Bcc). */
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

/** Non-ASCII header text (Arabic, accents, emoji) as an encoded word. */
const header = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);

const b64 = (s: string) =>
  Buffer.from(s, "utf8")
    .toString("base64")
    .replace(/.{76}/g, "$&\r\n");

export function buildMime(mail: Mail): string {
  const to = oneLine(mail.to).split(/\s/)[0];
  const lines = [
    ...(mail.from ? [`From: ${header(oneLine(mail.from.name))} <${oneLine(mail.from.email).split(/\s/)[0]}>`] : []),
    `To: ${to}`,
    ...(mail.replyTo ? [`Reply-To: ${oneLine(mail.replyTo).split(/\s/)[0]}`] : []),
    `Subject: ${header(oneLine(mail.subject))}`,
    ...Object.entries(mail.headers ?? {})
      .filter(([k]) => /^[A-Za-z][A-Za-z0-9-]{0,60}$/.test(k))
      .map(([k, v]) => `${k}: ${oneLine(v)}`),
    "MIME-Version: 1.0",
  ];
  const part = (type: string, body: string) => [`Content-Type: ${type}; charset="UTF-8"`, "Content-Transfer-Encoding: base64", "", b64(body)].join("\r\n");
  if (mail.html) {
    const boundary = `dmai-${Math.random().toString(36).slice(2)}`;
    lines.push(`Content-Type: multipart/alternative; boundary="${boundary}"`, "", `--${boundary}`, part("text/plain", mail.text), `--${boundary}`, part("text/html", mail.html), `--${boundary}--`);
  } else {
    lines.push(part("text/plain", mail.text));
  }
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}
