import { beforeEach, describe, expect, it } from "vitest";
import { agentFromTemplate } from "@/lib/agents/templates";
import { demoReply } from "@/lib/ai/demo";
import { defaultBooking } from "@/lib/booking/defaults";
import { buildInstructions } from "@/lib/ai/prompt";
import { resetKnowledgeCache, updateKnowledge } from "@/lib/knowledge/store";
import type { Passage } from "@/lib/knowledge/types";
import type { Agent, Conversation, Settings } from "@/lib/types";
import { chunk, source, useTempDataDir } from "./helpers";

const settings: Settings = {
  businessName: "Peak Form",
  businessInfo: "",
  autopilot: true,
  channelAgents: { instagram: null, messenger: null, whatsapp: null, website: null, email: null },
  widgetColor: "#000",
  widgetGreeting: "",
  assistant: { providerId: null, model: "" },
  booking: defaultBooking("Peak Form"),
};
const support: Agent = { id: "support", ...agentFromTemplate("support", { name: "Ava" }) };
const sales: Agent = { id: "sales", ...agentFromTemplate("sales", { name: "Leo" }) };
const convo = (text: string): Conversation => ({
  id: "c",
  channel: "instagram",
  customer: "x",
  status: "agent",
  agentId: null,
  contactId: null,
  flow: null,
  stage: "new",
  notes: "",
  unread: 0,
  createdAt: "",
  updatedAt: "",
  messages: [{ id: "m", author: "customer", text, at: "" }],
});
const passages: Passage[] = [
  { chunkId: "1", sourceId: "s", title: "Refund policy", url: "https://example.com/refunds", text: "Refunds within 14 days.", score: 3 },
  { chunkId: "2", sourceId: "s", title: "Hours", text: "Open 9 to 5.", score: 2 },
];

beforeEach(() => {
  useTempDataDir();
  resetKnowledgeCache();
});

describe("buildInstructions with the library", () => {
  it("lists passages under the library heading", () => {
    const s = buildInstructions(support, settings, convo("refund?"), "reply", undefined, passages, ["en"]);
    expect(s).toContain("## From your knowledge library");
    expect(s).toContain("Refund policy");
    expect(s).toContain("Hours");
    expect(s).toContain("If business info and a passage disagree, business info is right.");
  });

  it("has no library section without passages or library access", () => {
    const s = buildInstructions(support, settings, convo("refund?"), "reply");
    expect(s).not.toContain("## From your knowledge library");
    expect(s).not.toContain("search_knowledge");
  });

  it("tells the agent to search in the library's language for a different-language customer", () => {
    const s = buildInstructions(support, settings, convo("هل يمكنني استرجاع المبلغ؟"), "reply", undefined, [], ["en"]);
    expect(s).toContain("call search_knowledge with the question translated into English");
    expect(s).toContain("Still reply in the customer's language.");
  });
});

describe("demoReply with the library", () => {
  function seed() {
    updateKnowledge((k) => {
      k.sources.push(source({ id: "faq" }), source({ id: "sales-only", agentIds: ["sales"] }));
      k.chunks.push(chunk("faq", "Refunds: within 14 days of purchase. Shipping is free."), chunk("sales-only", "Secret discount code VIP50 for coaching."));
    });
  }

  it("answers from the library", () => {
    seed();
    // (demo mode hands "refund" requests to a person, so ask about the time window instead)
    expect(demoReply(support, settings, convo("within how many days can I return the program?"), "reply").text).toContain("14 days");
  });

  it("agent restricted to some sources: other agents never use them", () => {
    seed();
    expect(demoReply(support, settings, convo("any discount code for coaching?"), "reply").text).not.toContain("VIP50");
    expect(demoReply(sales, settings, convo("any discount code for coaching?"), "reply").text).toContain("VIP50");
  });

  it("prefers a passage that matches more of the question than a business-info line", () => {
    updateKnowledge((k) => {
      k.sources.push(source({ id: "prices" }));
      k.chunks.push(chunk("prices", "Family plan: $299 per month for up to 3 people."));
    });
    const s = { ...settings, businessInfo: "1:1 Coaching: custom training + nutrition plan, $199 per month." };
    const r = demoReply(support, s, convo("how much is the family plan?"), "reply");
    expect(r.text).toContain("$299");
    expect(r.sources).toEqual([{ title: "prices" }]);
  });

  it("answers a greeting or a thank-you without handing the chat to a person", () => {
    for (const hi of ["hi", "Hello!", "hey there", "مرحبا", "salam"]) {
      const r = demoReply(support, settings, convo(hi), "reply");
      expect(r.handoff).toBe(false);
      expect(r.text).toMatch(/help|مساعدتك/i);
    }
    const thanks = demoReply(sales, settings, convo("thanks a lot!"), "reply");
    expect(thanks.handoff).toBe(false);
    expect(thanks.text).toMatch(/welcome/i);
  });

  it("keeps business info when it matches as well as the library", () => {
    updateKnowledge((k) => {
      k.sources.push(source({ id: "old" }));
      k.chunks.push(chunk("old", "Shipping takes 10 days."));
    });
    const s = { ...settings, businessInfo: "Shipping takes 3 days." };
    const r = demoReply(support, s, convo("how long does shipping take?"), "reply");
    expect(r.text).toContain("3 days");
    expect(r.sources).toBeUndefined();
  });
});
