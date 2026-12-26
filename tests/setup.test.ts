import fs from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { setupStatus, startFresh } from "@/lib/setup";
import { readDb, updateDb } from "@/lib/store";
import { useTempDataDir } from "./knowledge/helpers";

let dir: string;
beforeEach(() => {
  dir = useTempDataDir();
});

describe("Get started checklist", () => {
  it("starts with the sample business, nothing tested, nothing connected", () => {
    const s = setupStatus(readDb(), 0);
    const byId = Object.fromEntries(s.steps.map((x) => [x.id, x]));
    expect(byId.business.done).toBe(false);
    expect(byId.test.done).toBe(false);
    expect(byId.ai.done).toBe(false);
    expect(byId.google).toMatchObject({ done: false, optional: true });
    expect(s.dismissed).toBe(false);
    expect(s.required).toBe(s.steps.filter((x) => !x.optional).length);
  });

  it("ticks steps off as you go", () => {
    updateDb((db) => {
      db.settings.businessInfo = "We sell handmade candles. Shipping is free over $50.";
      db.settings.setup = { tested: true, dismissed: false };
      db.providers.push({ id: "p", kind: "openai", name: "OpenAI", apiKey: "sk-x" });
    });
    // A saved key that no agent uses isn't "connected" yet.
    expect(setupStatus(readDb(), 2).steps.find((x) => x.id === "ai")?.done).toBe(false);
    updateDb((db) => void Object.assign(db.agents[0], { providerId: "p", model: "gpt-x", enabled: true }));
    const s = setupStatus(readDb(), 2);
    const done = s.steps.filter((x) => x.done).map((x) => x.id);
    expect(done).toEqual(expect.arrayContaining(["business", "test", "ai", "knowledge"]));
    expect(s.doneRequired).toBe(s.steps.filter((x) => !x.optional && x.done).length);
  });
});

describe("Start fresh", () => {
  it("clears sample chats, contacts and bookings, keeps your setup, and saves a backup first", () => {
    const before = readDb();
    const agents = before.agents.length;
    const automations = before.automations.length;
    const chats = before.conversations.length;
    expect(chats).toBeGreaterThan(0);

    const r = startFresh();
    const after = readDb();
    expect(after.conversations).toEqual([]);
    expect(after.contacts).toEqual([]);
    expect(after.bookings).toEqual([]);
    expect(after.agents).toHaveLength(agents);
    expect(after.automations).toHaveLength(automations);
    expect(fs.existsSync(r.backup)).toBe(true);
    expect(r.backup.startsWith(dir)).toBe(true);
    expect(JSON.parse(fs.readFileSync(r.backup, "utf8")).conversations.length).toBe(chats);
  });
});
