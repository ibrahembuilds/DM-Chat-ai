import fs from "node:fs";
import path from "node:path";
import { connection } from "next/server";
import { readDb } from "@/lib/store";
import pkg from "@/package.json";

/** For uptime monitors and Docker: is the app up and can it read and write its data? Public, shows nothing private. */
export async function GET() {
  await connection();
  try {
    readDb();
    const dir = process.env.DMAICHAT_DATA_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), ".data");
    fs.accessSync(dir, fs.constants.W_OK);
    return Response.json({ ok: true, version: pkg.version });
  } catch {
    return Response.json({ ok: false, error: "Can't read or write the data folder." }, { status: 503 });
  }
}
