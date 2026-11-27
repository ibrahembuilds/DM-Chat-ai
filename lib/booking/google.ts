import type { GoogleConnection } from "../types";
import { buildMime, type Mail } from "./mime";
import type { Busy } from "./slots";

// Talks to Google with plain fetch: sign-in, Calendar and Gmail. Five endpoints don't need the big SDK.
// Nothing here reads or writes app data; callers decide what to do with errors (see GoogleError.revoked).

export const SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  // Only the files this app creates (its own Sheets), never the rest of the owner's Drive.
  "https://www.googleapis.com/auth/drive.file",
  // Read new emails so customers' emails show up in the Inbox.
  "https://www.googleapis.com/auth/gmail.readonly",
];

const READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

/** Can we read the inbox? Connections made before the email inbox existed need a reconnect. */
export const canReadMail = (conn: GoogleConnection) => Boolean(conn.scopes?.includes(READ_SCOPE));

/** Reads from the Gmail API (the inbox). */
export const gmailGet = <T>(conn: GoogleConnection, path: string) => call<T>(conn, `https://gmail.googleapis.com/gmail/v1/users/me/${path}`);

const SHEETS_SCOPE = "https://www.googleapis.com/auth/drive.file";

/** Connections made before Sheets existed don't have this permission yet: the owner must reconnect. */
export const canUseSheets = (conn: GoogleConnection) => Boolean(conn.scopes?.includes(SHEETS_SCOPE));

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CAL = "https://www.googleapis.com/calendar/v3";

export class GoogleError extends Error {
  /** True when Google no longer accepts our refresh token: the owner must reconnect. */
  constructor(
    message: string,
    readonly revoked = false,
  ) {
    super(message);
  }
}

// Access tokens last an hour. Keep them in memory, per account.
type Token = { value: string; expires: number };
const g = globalThis as unknown as { __dmaiGoogleTokens?: Map<string, Token> };
const tokens: Map<string, Token> = (g.__dmaiGoogleTokens ??= new Map());

/** Tests only. */
export const __resetGoogleCache = () => tokens.clear();

export function authUrl(conn: GoogleConnection, redirectUri: string, state: string) {
  const q = new URLSearchParams({
    client_id: conn.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

async function tokenRequest(params: Record<string, string>) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string };
  if (!res.ok || !data.access_token) {
    if (data.error === "invalid_grant") throw new GoogleError("Google access was removed. Reconnect Google in Settings.", true);
    if (data.error === "invalid_client") throw new GoogleError("Google didn't accept the Client ID or secret. Check them in Settings.");
    throw new GoogleError(`Google sign-in failed${data.error_description ? `: ${data.error_description}` : "."}`);
  }
  return data as { access_token: string; refresh_token?: string; expires_in?: number; scope?: string };
}

/** After the owner approves on Google's page: keep the refresh token and see which account it is. */
export async function exchangeCode(conn: GoogleConnection, code: string, redirectUri: string) {
  const t = await tokenRequest({ code, client_id: conn.clientId, client_secret: conn.clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" });
  if (!t.refresh_token) throw new GoogleError("Google didn't give us lasting access. Remove DM AI CHAT from your Google account's third-party access, then connect again.");
  const me = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${t.access_token}` } }).then((r) => r.json() as Promise<{ email?: string }>);
  return { refreshToken: t.refresh_token, email: me.email ?? null, scopes: (t.scope ?? "").split(" ").filter(Boolean) };
}

async function accessToken(conn: GoogleConnection) {
  if (!conn.refreshToken) throw new GoogleError("Google isn't connected yet.");
  const key = `${conn.clientId}:${conn.refreshToken}`;
  const cached = tokens.get(key);
  if (cached && cached.expires > Date.now() + 60_000) return cached.value;
  const t = await tokenRequest({ refresh_token: conn.refreshToken, client_id: conn.clientId, client_secret: conn.clientSecret, grant_type: "refresh_token" });
  tokens.set(key, { value: t.access_token, expires: Date.now() + (t.expires_in ?? 3600) * 1000 });
  return t.access_token;
}

async function call<T>(conn: GoogleConnection, url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: { authorization: `Bearer ${await accessToken(conn)}`, ...(init.body ? { "content-type": "application/json" } : {}) },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) {
    if (res.status === 401) tokens.clear();
    throw new GoogleError(`Google couldn't do that (${res.status}${data.error?.message ? `: ${data.error.message}` : ""}).`);
  }
  return data;
}

const calPath = (conn: GoogleConnection) => `${CAL}/calendars/${encodeURIComponent(conn.calendarId || "primary")}`;

export async function freeBusy(conn: GoogleConnection, from: string, to: string): Promise<Busy[]> {
  const id = conn.calendarId || "primary";
  const data = await call<{ calendars?: Record<string, { busy?: Busy[] }> }>(conn, `${CAL}/freeBusy`, {
    method: "POST",
    body: { timeMin: from, timeMax: to, items: [{ id }] },
  });
  return data.calendars?.[id]?.busy ?? [];
}

export async function insertEvent(
  conn: GoogleConnection,
  e: { summary: string; description: string; start: string; end: string; attendeeEmail: string; requestId: string },
): Promise<{ eventId: string; meetUrl?: string }> {
  const data = await call<{ id: string; hangoutLink?: string }>(conn, `${calPath(conn)}/events?conferenceDataVersion=1&sendUpdates=all`, {
    method: "POST",
    body: {
      summary: e.summary,
      description: e.description,
      start: { dateTime: e.start },
      end: { dateTime: e.end },
      attendees: [{ email: e.attendeeEmail }],
      conferenceData: { createRequest: { requestId: e.requestId, conferenceSolutionKey: { type: "hangoutsMeet" } } },
    },
  });
  return { eventId: data.id, ...(data.hangoutLink ? { meetUrl: data.hangoutLink } : {}) };
}

export async function deleteEvent(conn: GoogleConnection, eventId: string) {
  await call(conn, `${calPath(conn)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`, { method: "DELETE" });
}

/** Calendars the owner can add events to. */
export async function listCalendars(conn: GoogleConnection) {
  const data = await call<{ items?: { id: string; summary: string; primary?: boolean; accessRole: string }[] }>(conn, `${CAL}/users/me/calendarList`);
  return (data.items ?? [])
    .filter((c) => c.accessRole === "owner" || c.accessRole === "writer")
    .map((c) => ({ id: c.id, name: c.summary, primary: Boolean(c.primary) }));
}

/** Sends as the owner. `threadId` keeps a reply in the same Gmail conversation. Returns Gmail's message and thread ids. */
export async function sendMail(conn: GoogleConnection, mail: Mail, threadId?: string) {
  return call<{ id?: string; threadId?: string }>(conn, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    body: { raw: buildMime(mail), ...(threadId ? { threadId } : {}) },
  });
}

/** An event on the owner's own calendar (a reminder for them): no guests, no invites. */
export async function insertOwnerEvent(conn: GoogleConnection, e: { summary: string; description: string; start: string; end: string }) {
  const data = await call<{ id: string; htmlLink?: string }>(conn, `${calPath(conn)}/events?sendUpdates=none`, {
    method: "POST",
    body: { summary: e.summary, description: e.description, start: { dateTime: e.start }, end: { dateTime: e.end } },
  });
  return { eventId: data.id, url: data.htmlLink ?? null };
}

const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";

/** A new spreadsheet in the owner's Drive, with a header row. */
export async function createSheet(conn: GoogleConnection, title: string, headers: string[]) {
  const data = await call<{ spreadsheetId: string; spreadsheetUrl: string }>(conn, SHEETS, { method: "POST", body: { properties: { title } } });
  await appendRow(conn, data.spreadsheetId, headers);
  return { id: data.spreadsheetId, url: data.spreadsheetUrl };
}

/** Adds one row at the bottom. RAW: what people typed is stored as text, never run as a formula. */
export async function appendRow(conn: GoogleConnection, sheetId: string, values: string[]) {
  await call(conn, `${SHEETS}/${encodeURIComponent(sheetId)}/values/A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: "POST",
    body: { values: [values] },
  });
}
