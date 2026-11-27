import type { Db } from "../types";
import { emailReady, sentToday } from "./send";

/** Email settings as the browser may see them: never the keys or the SMTP password. */
export function publicEmail(db: Db) {
  const { resendKey, brevoKey, smtp, ...rest } = db.email;
  return {
    ...rest,
    smtp: { host: smtp.host, port: smtp.port, secure: smtp.secure, user: smtp.user },
    hasResendKey: Boolean(resendKey),
    hasBrevoKey: Boolean(brevoKey),
    hasSmtpPass: Boolean(smtp.pass),
    gmailConnected: Boolean(db.google.refreshToken && !db.google.error),
    gmailAddress: db.google.email,
    ready: emailReady(db),
    sentToday: sentToday(db),
  };
}
export type PublicEmail = ReturnType<typeof publicEmail>;
