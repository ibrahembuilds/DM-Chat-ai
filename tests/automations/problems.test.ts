import { describe, expect, it } from "vitest";
import { TEMPLATES } from "@/lib/automation-templates";
import { graphFromSteps, newStep, outputsOf, problemsOf, reachable, shadowedBy } from "@/lib/flows";
import type { Automation, Step, StepType, Trigger } from "@/lib/types";

const step = (type: StepType, patch: object = {}) => ({ ...newStep(type), ...patch }) as Step;
const flow = (trigger: Trigger, steps: Step[], over: Partial<Automation> = {}): Automation => ({
  id: "a", name: "A", enabled: true, trigger, keywords: [], fired: 0, ...graphFromSteps(steps), ...over,
});
const texts = (a: Automation, agents?: Parameters<typeof problemsOf>[1]) => problemsOf(a, agents).map((p) => p.text).join("\n");

describe("problems the editor warns about", () => {
  it("nothing to say about a finished automation", () => {
    expect(problemsOf(flow("dm", [step("message", { text: "Hi!" }), step("tag", { tag: "lead" }), step("agent")]))).toEqual([]);
  });

  it("empty and unfinished steps", () => {
    expect(texts(flow("dm", []))).toContain("Nothing happens yet");
    expect(texts(flow("dm", [step("message")]))).toContain("empty");
    expect(texts(flow("dm", [step("message", { text: "It's $___" })]))).toContain("sample text");
    expect(texts(flow("dm", [step("tag")]))).toContain("Write the tag");
    expect(texts(flow("dm", [step("webhook", { url: "zapier" })]))).toContain("web address");
    expect(texts(flow("dm", [step("condition", { check: "has_tag", value: "" })]))).toContain("compare with");
    expect(texts(flow("dm", [step("choice", { options: [{ id: "1", label: "Yes" }, { id: "2", label: "yes " }] })]))).toContain("same text");
  });

  it("an agent that was deleted or is turned off", () => {
    const a = flow("dm", [step("agent", { agentId: "x" })]);
    expect(texts(a, [])).toContain("deleted");
    expect(texts(a, [{ id: "x", name: "Ava", enabled: false }])).toContain("Ava is turned off");
    expect(texts(a, [{ id: "x", name: "Ava", enabled: true }])).toBe("");
  });

  it("a follow-up after Meta's 24 hours, but not on the website", () => {
    const steps = [step("message", { text: "Hi" }), step("wait", { amount: 2, unit: "days" }), step("message", { text: "Still there?" })];
    const p = problemsOf(flow("dm", steps, { channels: ["instagram"] }));
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ level: "fix", node: steps[2].id });
    expect(problemsOf(flow("dm", steps, { channels: ["website"] }))).toEqual([]);
    expect(problemsOf(flow("dm", steps, { channels: ["website", "instagram"] }))[0].level).toBe("note");
    // Several short waits add up.
    expect(texts(flow("dm", [step("wait", { amount: 13, unit: "hours" }), step("wait", { amount: 13, unit: "hours" }), step("message", { text: "Hi" })], { channels: ["whatsapp"] }))).toContain("24 hours");
  });

  it("a second message after a comment, unless the person answered first", () => {
    const wait = step("wait", { amount: 1, unit: "hours" });
    expect(texts(flow("comment", [step("message", { text: "Hi" }), wait, step("message", { text: "And?" })]))).toContain("one private message");
    expect(texts(flow("comment", [step("ask"), wait, step("message", { text: "And?" })]))).toBe("");
  });

  it("a circle without a question in it", () => {
    const m = step("message", { text: "Hi" });
    const a = flow("dm", [m]);
    a.edges.push({ id: "back", from: m.id, handle: "out", to: m.id });
    expect(texts(a)).toContain("comes back here");
  });
});

describe("an automation that never gets a chance", () => {
  const a = (id: string, keywords: string[], over: Partial<Automation> = {}) => ({ ...flow("dm", []), id, keywords, ...over });
  it("is spotted when an earlier one always answers first", () => {
    const all = [a("1", ["price", "cost"]), a("2", ["price"]), a("3", []), a("4", [])];
    expect(shadowedBy(all[1], all)?.id).toBe("1");
    expect(shadowedBy(all[3], all)?.id).toBe("3");
    expect(shadowedBy(all[0], all)).toBeUndefined();
    expect(shadowedBy(all[2], all)).toBeUndefined();
  });
  it("isn't when the earlier one is off or listens somewhere else", () => {
    const later = a("2", ["price"]);
    expect(shadowedBy(later, [a("1", ["price"], { enabled: false }), later])).toBeUndefined();
    expect(shadowedBy(later, [a("1", ["price"], { channels: ["whatsapp"] }), later])).toBeUndefined();
  });
});

describe("templates", () => {
  it.each(TEMPLATES.map((t) => [t.name, t] as const))("%s is complete: only sample text is left to fill in", (_, t) => {
    const built = { ...t.build(), id: "x", fired: 0 };
    expect(built.enabled).toBe(false);
    expect(problemsOf(built).filter((p) => !p.text.includes("sample text"))).toEqual([]);
    const live = reachable(built.edges);
    expect(built.steps.every((s) => live.has(s.id))).toBe(true);
    for (const e of built.edges.filter((x) => x.from !== "trigger")) {
      expect(outputsOf(built.steps.find((s) => s.id === e.from)!).map((o) => o.id)).toContain(e.handle);
    }
  });
});
