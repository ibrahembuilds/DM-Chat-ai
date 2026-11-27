import { beforeEach, describe, expect, it } from "vitest";
import { matches, processIncoming } from "@/lib/engine";
import { duplicateAutomation, newStep, TRIGGER_CHANNELS } from "@/lib/flows";
import { readDb } from "@/lib/store";
import type { Automation, Db, Step } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

const auto = (over: Partial<Automation> = {}): Automation => {
  const msg = { ...newStep("message"), text: "Hi from WhatsApp only" } as Step;
  return { id: "a1", name: "WA only", enabled: true, trigger: "dm", keywords: [], steps: [msg], edges: [{ id: "e1", from: "trigger", handle: "out", to: msg.id }], layout: { trigger: { x: 0, y: 0 }, [msg.id]: { x: 1, y: 1 } }, fired: 3, ...over };
};

let db: Db;
beforeEach(() => {
  useTempDataDir();
  db = structuredClone(readDb());
});

describe("choose which chats a trigger listens on", () => {
  it("matches only the chosen channels, or every channel when none are chosen", () => {
    expect(matches(auto({ channels: ["whatsapp"] }), "dm", "hi", "whatsapp")).toBe(true);
    expect(matches(auto({ channels: ["whatsapp"] }), "dm", "hi", "instagram")).toBe(false);
    expect(matches(auto(), "dm", "hi", "instagram")).toBe(true);
    expect(matches(auto({ channels: [] }), "dm", "hi", "website")).toBe(true);
  });

  it("the engine skips an automation for other chats", async () => {
    db.automations = [auto({ channels: ["whatsapp"] })];
    const ig = await processIncoming(db, { channel: "instagram", trigger: "dm", customer: "a", text: "hello" });
    expect(ig.trace.some((t) => t.kind === "match")).toBe(false);
    const wa = await processIncoming(db, { channel: "whatsapp", trigger: "dm", customer: "b", text: "hello" });
    expect(wa.convo.messages.some((m) => m.text === "Hi from WhatsApp only")).toBe(true);
  });

  it("knows which chats each trigger can come from", () => {
    expect(TRIGGER_CHANNELS.dm).toEqual(expect.arrayContaining(["instagram", "messenger", "whatsapp", "website"]));
    expect(TRIGGER_CHANNELS.story_reply).toEqual(["instagram"]);
  });
});

describe("duplicate an automation", () => {
  it("copies everything with new ids, wired the same way, switched off", () => {
    const a = auto({ channels: ["whatsapp"] });
    const c = duplicateAutomation(a);
    expect(c.name).toBe("Copy of WA only");
    expect(c.enabled).toBe(false);
    expect(c.fired).toBe(0);
    expect(c.channels).toEqual(["whatsapp"]);
    expect(c.steps[0].id).not.toBe(a.steps[0].id);
    expect(c.edges[0]).toMatchObject({ from: "trigger", handle: "out", to: c.steps[0].id });
    expect(c.edges[0].id).not.toBe("e1");
    expect(c.layout[c.steps[0].id]).toEqual({ x: 1, y: 1 });
    expect(c.layout.trigger).toEqual({ x: 0, y: 0 });
    expect("id" in c).toBe(false);
  });
});
