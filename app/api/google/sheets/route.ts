import { googleReady } from "@/lib/booking/calendar";
import { GoogleError, canUseSheets, createSheet } from "@/lib/booking/google";
import { SHEET_HEADERS } from "@/lib/google-steps";
import { readDb, updateDb } from "@/lib/store";

/** "Create sheet" in an Add row to Google Sheet step: makes a spreadsheet in the owner's Drive with a header row. */
export async function POST(req: Request) {
  const { title } = (await req.json().catch(() => ({}))) as { title?: string };
  const db = readDb();
  if (!googleReady(db)) return Response.json({ error: "Connect Google in Settings first." }, { status: 400 });
  if (!canUseSheets(db.google)) return Response.json({ error: "Reconnect Google in Settings to allow Google Sheets." }, { status: 400 });
  const name = String(title ?? "").trim().slice(0, 100) || `${db.settings.businessName} leads`;
  try {
    const sheet = await createSheet(db.google, name, SHEET_HEADERS);
    return Response.json({ ...sheet, title: name });
  } catch (err) {
    if (err instanceof GoogleError && err.revoked) updateDb((d) => void (d.google.error = err.message));
    const message = err instanceof Error ? err.message : "Couldn't create the sheet.";
    // The most common cause: the Sheets API isn't turned on in Google Cloud yet.
    const hint = /403|disabled|has not been used/i.test(message) ? " Turn on the Google Sheets API in Google Cloud, then try again." : "";
    return Response.json({ error: `${message}${hint}` }, { status: 502 });
  }
}
