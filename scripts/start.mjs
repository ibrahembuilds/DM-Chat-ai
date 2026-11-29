// One command to run DM AI CHAT: checks Node.js, installs what's needed the first time,
// builds when the code changed, picks a free port, and opens your browser.
// Used by start-windows.bat and start.sh. Run it yourself with: node scripts/start.mjs

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);

const say = (msg) => console.log(`\n  ${msg}`);
const fail = (msg) => {
  console.error(`\n  ✗ ${msg}\n`);
  process.exit(1);
};

// 1. Node.js 22.12 or newer (PDF import and the test runner need it; Node 20 is end-of-life).
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 12)) {
  fail(`Node.js ${process.versions.node} is too old. Install the LTS version (22 or newer) from https://nodejs.org, then run this again.`);
}

const next = path.join(root, "node_modules", "next", "dist", "bin", "next");

// 2. Install packages the first time (or when package.json changed).
const installedAt = fs.existsSync(next) ? fs.statSync(path.join(root, "node_modules", ".package-lock.json"), { throwIfNoEntry: false })?.mtimeMs ?? 0 : 0;
if (!installedAt || fs.statSync("package.json").mtimeMs > installedAt) {
  say("Installing what DM AI CHAT needs (first time only, about a minute)…");
  // Use the npm that ships next to this Node.js, so a broken global npm can't get in the way.
  const local = path.join(path.dirname(process.execPath), process.platform === "win32" ? "npm.cmd" : "npm");
  const npm = fs.existsSync(local) ? local : "npm";
  const r = spawnSync(`"${npm}" install --no-audit --no-fund`, { stdio: "inherit", shell: true });
  if (r.status !== 0) fail("Installing failed. Check your internet connection and try again.");
}

// 3. Build when there's no build yet, or the code is newer than the build.
function newest(dir) {
  let t = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs);
  }
  return t;
}
const built = fs.statSync(path.join(".next", "BUILD_ID"), { throwIfNoEntry: false })?.mtimeMs ?? 0;
const changed = Math.max(
  ...["app", "components", "lib", "public"].map(newest),
  ...["package.json", "next.config.ts", "instrumentation.ts", "proxy.ts"].map((f) => fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0),
);
if (!built || changed > built) {
  say(built ? "Updating the app with your changes…" : "Preparing the app (first time only, 1–2 minutes)…");
  const r = spawnSync(process.execPath, [next, "build"], { stdio: "inherit" });
  if (r.status !== 0) fail("Building failed. The messages above say why.");
}

// 4. A free port: PORT if set, else the first free one from 3000.
const isFree = (port) =>
  new Promise((resolve) => {
    const s = net.createServer().once("error", () => resolve(false));
    s.once("listening", () => s.close(() => resolve(true))).listen(port);
  });
let port = Number(process.env.PORT) || 3000;
if (!process.env.PORT) while (!(await isFree(port)) && port < 3020) port++;
const url = `http://localhost:${port}`;

// 5. Start, wait until it answers, then open the browser.
const server = spawn(process.execPath, [next, "start", "-p", String(port)], { stdio: ["ignore", "ignore", "inherit"] });
server.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => server.kill(sig));

for (let i = 0; i < 120; i++) {
  // Any answer that is not a server error means it is up (with a password on, it answers 401).
  const ok = await fetch(`${url}/api/settings`).then((r) => r.status < 500, () => false);
  if (ok) break;
  await new Promise((r) => setTimeout(r, 500));
}

console.log(`
  ✓ DM AI CHAT is running at ${url}

    Your data is saved in the ".data" folder next to this file.
    Keep this window open while you use it. Press Ctrl+C to stop.
`);

if (!process.env.NO_OPEN) {
  const open = process.platform === "win32" ? `start "" "${url}"` : process.platform === "darwin" ? `open "${url}"` : `xdg-open "${url}"`;
  spawn(open, { shell: true, stdio: "ignore", detached: true }).unref();
}
