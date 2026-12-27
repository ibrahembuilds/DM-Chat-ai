import fs from "node:fs";
import path from "node:path";

// Daily backups: once a day the scheduler copies the data files into .data/backups/<date>/ and keeps the last 14 days.
// To restore, stop the app and copy the files from a backup folder back into .data.

const KEEP_DAYS = 14;
const FILES = ["db.json", "knowledge.json", "auth.json", "mcp.json", "chatgpt.json"];

const dataDir = () => process.env.DMAICHAT_DATA_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), ".data");
const backupsDir = () => path.join(dataDir(), "backups");
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Is today's backup still to be made? (Cheap: one folder check.) */
export const backupDue = (now = Date.now()) => fs.existsSync(path.join(dataDir(), "db.json")) && !fs.existsSync(path.join(backupsDir(), dayOf(now)));

/** Makes today's backup if there isn't one yet. Returns true if it made one. */
export function backupData(now = Date.now()): boolean {
  if (!backupDue(now)) return false;
  const target = path.join(backupsDir(), dayOf(now));
  const tmp = `${target}.tmp`;
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  for (const f of FILES) {
    const src = path.join(/* turbopackIgnore: true */ dataDir(), f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(tmp, f));
  }
  // Only a complete copy gets the date's name.
  fs.renameSync(tmp, target);
  const days = fs
    .readdirSync(backupsDir())
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  for (const old of days.slice(0, Math.max(0, days.length - KEEP_DAYS))) fs.rmSync(path.join(backupsDir(), old), { recursive: true, force: true });
  return true;
}
