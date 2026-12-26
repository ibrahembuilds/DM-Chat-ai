import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { withLock } from "@/lib/lock";
import { readDb, transact, updateDb } from "@/lib/store";
import { useTempDataDir } from "./knowledge/helpers";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let dir: string;
beforeEach(() => void (dir = useTempDataDir()));

describe("transact()", () => {
  it("runs one lane in order and different lanes side by side", async () => {
    const log: string[] = [];
    const job = (name: string, ms: number, lane: string) =>
      transact(async () => {
        log.push(`${name}+`);
        await sleep(ms);
        log.push(`${name}-`);
      }, lane);
    await Promise.all([job("a1", 40, "a"), job("a2", 1, "a"), job("b", 5, "b")]);
    expect(log).toEqual(["a1+", "b+", "b-", "a1-", "a2+", "a2-"]);
  });

  it("keeps changes made in between by other lanes and by updateDb", async () => {
    await Promise.all([
      transact(async (db) => {
        await sleep(20);
        db.settings.businessInfo = "slow";
      }, "x"),
      transact(async (db) => void (db.settings.businessName = "Fast"), "y"),
      sleep(5).then(() => updateDb((db) => void (db.settings.autopilot = false))),
    ]);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, "db.json"), "utf8")).settings;
    expect(saved).toMatchObject({ businessInfo: "slow", businessName: "Fast", autopilot: false });
  });

  it("carries on after a job that failed", async () => {
    await expect(transact(async () => Promise.reject(new Error("no")), "x")).rejects.toThrow("no");
    expect(await transact(async (db) => db.version, "x")).toBe(7);
  });
});

it("withLock() lets one in at a time, also after an error", async () => {
  let inside = 0;
  let most = 0;
  const job = (fail: boolean) =>
    withLock("slot", async () => {
      most = Math.max(most, ++inside);
      await sleep(3);
      inside--;
      if (fail) throw new Error("x");
    });
  const r = await Promise.allSettled([job(false), job(true), job(false)]);
  expect(r.map((x) => x.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
  expect(most).toBe(1);
});

it("upgrades a version 6 file: keeps the chats, adds channels, and leaves a copy of the old file", () => {
  const old = structuredClone(readDb()) as unknown as Record<string, unknown>;
  old.version = 6;
  delete old.channels;
  delete old.inbound;
  const fresh = useTempDataDir();
  fs.mkdirSync(fresh, { recursive: true });
  fs.writeFileSync(path.join(fresh, "db.json"), JSON.stringify(old));
  const db = readDb();
  expect(db.version).toBe(7);
  expect(db.conversations).toEqual(old.conversations);
  expect(db.channels).toMatchObject({ instagram: null, messenger: null, whatsapp: null, verifyToken: expect.stringMatching(/^[0-9a-f]{24}$/) });
  expect(db.inbound).toEqual([]);
  expect(fs.readdirSync(fresh).some((f) => f.startsWith("db.v6-backup-"))).toBe(true);
});
