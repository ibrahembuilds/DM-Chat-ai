import { connection } from "next/server";
import { contactRows } from "@/lib/contacts";
import { readDb } from "@/lib/store";
import { CHANNEL_LABEL } from "@/lib/types";

const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Download every contact as a CSV file (opens in Excel / Google Sheets). */
export async function GET() {
  await connection();
  const rows = contactRows(readDb());
  const custom = [...new Set(rows.flatMap((r) => Object.keys(r.fields)))];
  const header = ["Name", "Email", "Phone", "Tags", "Channels", "Stage", "Last seen", "Notes", ...custom];
  const lines = rows.map((r) =>
    [r.name, r.email, r.phone, r.tags.join(" "), r.channels.map((c) => `${CHANNEL_LABEL[c]}: ${r.handles[c] ?? ""}`).join(" | "), r.stage ?? "", r.lastSeen, r.notes, ...custom.map((k) => r.fields[k] ?? "")]
      .map((v) => cell(String(v)))
      .join(","),
  );
  return new Response([header.join(","), ...lines].join("\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="contacts.csv"` },
  });
}
