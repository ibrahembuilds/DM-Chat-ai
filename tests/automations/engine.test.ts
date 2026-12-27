import { beforeEach, describe, expect, it } from "vitest";
import { findRule, hasWord, processIncoming, resumeFlow } from "@/lib/engine";
import { newStep } from "@/lib/flows";
import { readDb } from "@/lib/store";
import { fillTemplate } from "@/lib/template";
import { answerFor, emptyContact } from "@/lib/contacts";
import type { Automation, Db, Step, StepType } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

const step = <T extends StepType>(type: T, id: string, patch: object = {}) => ({ ...newStep(type), id, ...patch }) as Step;
const auto = (over: Partial<Automation>, steps: Step[], links: [string, string, string?][]): Automation => ({
  id: "a1",
  name: "Test",
  enabled: true,
  trigger: "dm",
  keywords: [],
  steps,
  edges: links.map(([from, to, handle = "out"], i) => ({ id: `e${i}`, from, handle, to })),
  layout: {},
  fired: 0,
  ...over,
});

let db: Db;
const send = (text: string, over: object = {}) => processIncoming(db, { channel: "instagram", trigger: "dm", customer: "maya", text, ...over });
beforeEach(() => {
  useTempDataDir();
  db = structuredClone(readDb());
  db.automations = [];
});

describe("keywords", () => {
  it("match whole words, in any alphabet, whatever the case", () => {
    expect(hasWord("LINK please!", "link")).toBe(true);
    expect(hasWord("I'm blinking", "link")).toBe(false);
    expect(hasWord("hi", "hi")).toBe(true);
    expect(hasWord("this is nice", "hi")).toBe(false);
    expect(hasWord("how much is it?", "how much")).toBe(true);
    expect(hasWord("كم السعر؟", "السعر")).toBe(true);
    expect(hasWord("Café?", "cafe\u0301")).toBe(true);
    expect(hasWord("price $20", "$20")).toBe(true);
    expect(hasWord("anything", " ")).toBe(false);
  });

  it("an automation with a matching word beats one for any message, whatever the order", () => {
    const any = auto({ id: "any", name: "Welcome" }, [], []);
    const price = auto({ id: "price", name: "Price", keywords: ["price"] }, [], []);
    db.automations = [any, price];
    expect(findRule(db, { trigger: "dm", channel: "instagram", text: "price?" })?.id).toBe("price");
    expect(findRule(db, { trigger: "dm", channel: "instagram", text: "hello" })?.id).toBe("any");
    price.enabled = false;
    expect(findRule(db, { trigger: "dm", channel: "instagram", text: "price?" })?.id).toBe("any");
  });
});

describe("placeholders", () => {
  it("fill in what we know, and never greet someone by a made-up name", () => {
    const c = { ...emptyContact({ name: "Maya Lopez" }), email: "maya@example.com", fields: { goal: "run a 10k" } };
    expect(fillTemplate("Hi {first name}, {GOAL} on {channel}? {email}{unknown}", c, "instagram")).toBe("Hi Maya, run a 10k on Instagram? maya@example.com");
    expect(fillTemplate("Hi {name}!", emptyContact({ name: "Visitor ab12" }))).toBe("Hi there!");
    for (const name of ["+1 650 555 1234", "maya.fit", "sam_92", "a@b.co"]) expect(fillTemplate("Hi {first name}!", emptyContact({ name }))).toBe("Hi there!");
    for (const name of ["Maya", "J.R. Smith", "مريم"]) expect(fillTemplate("{name}", emptyContact({ name }))).toBe(name);
  });
});

describe("a path that goes in circles", () => {
  it("stops instead of sending the same message forever", async () => {
    db.automations = [auto({}, [step("message", "m1", { text: "One" }), step("message", "m2", { text: "Two" })], [["trigger", "m1"], ["m1", "m2"], ["m2", "m1"]])];
    const r = await send("hi");
    expect(r.convo.messages.filter((m) => m.author === "automation").map((m) => m.text)).toEqual(["One", "Two"]);
    expect(r.trace.find((t) => t.kind === "error")).toMatchObject({ node: "m1", text: expect.stringContaining("loops back") });
  });

  it("also stops when there's a wait in the circle", async () => {
    db.automations = [auto({}, [step("message", "m1", { text: "Ping" }), step("wait", "w", { amount: 1, unit: "minutes" })], [["trigger", "m1"], ["m1", "w"], ["w", "m1"]])];
    const { convo } = await send("hi");
    expect(convo.flow?.passed).toEqual(["m1", "w"]);
    for (let i = 0; i < 3; i++) await resumeFlow(db, convo, Date.now() + 3_600_000);
    expect(convo.messages.filter((m) => m.text === "Ping")).toHaveLength(1);
    expect(convo.flow).toBeNull();
  });

  it("may go back to a question, because the customer answers in between", async () => {
    const ask = step("choice", "q", { question: "Again?", options: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }] });
    db.automations = [auto({}, [ask], [["trigger", "q"], ["q", "q", "yes"]])];
    await send("hi");
    await send("Yes");
    const { convo } = await send("Yes");
    expect(convo.messages.filter((m) => m.text === "Again?")).toHaveLength(3);
  });
});

describe("following a run on the canvas", () => {
  it("says which step each line is about", async () => {
    db.automations = [auto({}, [step("message", "m1", { text: "Hi" }), step("tag", "t1", { tag: "lead" })], [["trigger", "m1"], ["m1", "t1"]])];
    const r = await send("hi");
    expect(r.trace.slice(0, 3).map((t) => t.node)).toEqual(["trigger", "m1", "t1"]);
  });
});

describe("comments and mentions without an automation", () => {
  it("get no message at all", async () => {
    for (const trigger of ["comment", "mention"] as const) {
      const r = await send("so cute!", { trigger, customer: trigger });
      expect(r.convo.messages.filter((m) => m.author !== "customer")).toEqual([]);
    }
  });
});

describe("answers written like people write them", () => {
  it("finds the email or phone number inside a sentence", () => {
    expect(answerFor("email", "sure, it's Kim.Lee+dm@example.co.uk.")).toBe("Kim.Lee+dm@example.co.uk");
    expect(answerFor("email", "<kim@example.org>")).toBe("kim@example.org");
    expect(answerFor("email", "إيميلي kim@example.org، شكرا")).toBe("kim@example.org");
    expect(answerFor("email", "kim at example")).toBeNull();
    expect(answerFor("phone", "call me on +1 (555) 019-9222 after 5")).toBe("+1 (555) 019-9222");
    expect(answerFor("phone", "رقمي ٠٥٥١٢٣٤٥٦٧")).toBe("0551234567");
    expect(answerFor("phone", "in 2 weeks")).toBeNull();
    expect(answerFor("goal", "  lose 10 kg ")).toBe("lose 10 kg");
  });

  it("an Ask step saves just the address and goes on", async () => {
    db.automations = [auto({ keywords: ["go"] }, [step("ask", "q", { question: "Email?", field: "email" }), step("message", "m", { text: "Thanks" })], [["trigger", "q"], ["q", "m"]])];
    await send("go");
    await send("no idea what you mean");
    expect(db.contacts.find((c) => c.handles.instagram === "maya")?.email).toBe("");
    await send("my email is maya@example.com!");
    expect(db.contacts.find((c) => c.handles.instagram === "maya")?.email).toBe("maya@example.com");
    expect(db.conversations.find((c) => c.customer === "maya")?.messages.at(-1)?.text).toBe("Thanks");
  });

  it("an email typed to an agent is saved even if the agent forgets", async () => {
    await send("hi, I'm jo@example.com, how much is coaching?", { customer: "jo" });
    expect(db.contacts.find((c) => c.handles.instagram === "jo")?.email).toBe("jo@example.com");
  });
});
