import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { __resetAuth, isSecureRequest } from "@/lib/auth";
import { backupData } from "@/lib/backup";
import { publicOrigin } from "@/lib/http";
import { readDb } from "@/lib/store";
import { proxy } from "@/proxy";
import { useTempDataDir } from "./knowledge/helpers";

let dir: string;
beforeEach(() => {
  dir = useTempDataDir();
  __resetAuth();
});
afterEach(() => {
  delete process.env.DMAICHAT_NO_SAMPLES;
  delete process.env.DMAICHAT_REQUIRE_PASSWORD;
  delete process.env.DMAICHAT_PASSWORD;
  delete process.env.DMAICHAT_URL;
});

describe("daily backups", () => {
  it("copies the data once a day and keeps the last 14 days", () => {
    readDb();
    const day = (d: number) => new Date(Date.UTC(2026, 10, d, 12)).getTime();
    expect(backupData(day(1))).toBe(true);
    expect(backupData(day(1) + 3_600_000)).toBe(false); // same day: nothing new
    expect(fs.existsSync(path.join(dir, "backups", "2026-11-01", "db.json"))).toBe(true);
    for (let d = 2; d <= 20; d++) backupData(day(d));
    const kept = fs.readdirSync(path.join(dir, "backups")).sort();
    expect(kept).toHaveLength(14);
    expect(kept[0]).toBe("2026-11-07");
  });
});

describe("behind HTTPS", () => {
  it("knows a request came over HTTPS, also through a proxy", () => {
    expect(isSecureRequest(new Request("https://chat.example.com/x"))).toBe(true);
    expect(isSecureRequest(new Request("http://localhost:3000/x", { headers: { "x-forwarded-proto": "https" } }))).toBe(true);
    expect(isSecureRequest(new Request("http://localhost:3000/x"))).toBe(false);
  });

  it("builds widget and email links with the public https address", () => {
    const proxied = new Request("http://chat.example.com/widget.js", { headers: { "x-forwarded-proto": "https" } });
    expect(publicOrigin(proxied)).toBe("https://chat.example.com");
    expect(publicOrigin(new Request("http://localhost:3000/widget.js"))).toBe("http://localhost:3000");
    process.env.DMAICHAT_URL = "https://chat.mybiz.com/";
    expect(publicOrigin(new Request("http://10.0.0.5:3000/widget.js"))).toBe("https://chat.mybiz.com");
  });
});

describe("empty start", () => {
  it("DMAICHAT_NO_SAMPLES starts without sample chats or contacts", () => {
    process.env.DMAICHAT_NO_SAMPLES = "1";
    const db = readDb();
    expect(db.conversations).toEqual([]);
    expect(db.contacts).toEqual([]);
    expect(db.agents.length).toBeGreaterThan(0);
  });
});

describe("locked until a password is set", () => {
  const req = (p: string) => new NextRequest(`http://chat.example.com${p}`);
  it("on a server that requires one, admin pages are locked and customers' pages still work", async () => {
    process.env.DMAICHAT_REQUIRE_PASSWORD = "1";
    const page = proxy(req("/settings"));
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toBe("http://chat.example.com/locked");
    const api = proxy(req("/api/settings"));
    expect(api.status).toBe(403);
    expect(proxy(req("/book/x")).headers.get("x-middleware-next")).toBe("1");
    expect(proxy(req("/api/health")).headers.get("x-middleware-next")).toBe("1");
    expect(proxy(req("/locked")).headers.get("x-middleware-next")).toBe("1");
    process.env.DMAICHAT_PASSWORD = "a-strong-password";
    expect(proxy(req("/settings")).headers.get("location")).toContain("/login");
  });
});
