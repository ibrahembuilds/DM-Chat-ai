import { ROLE_TEMPLATES } from "../agents/templates";
import { detectLanguage } from "../knowledge/text";
import type { Passage } from "../knowledge/types";
import type { Agent, Contact, Conversation, Settings } from "../types";
import { CHANNEL_LABEL, STAGE_LABEL } from "../types";

const TONE = {
  friendly: "warm and friendly, like a helpful person who loves their work",
  professional: "polite, clear and professional",
  playful: "upbeat and playful, with the odd emoji",
};

const LANGUAGE_NAME: Record<string, string> = { en: "English", ar: "Arabic", zh: "Chinese", ja: "Japanese", th: "Thai", es: "Spanish", fr: "French", de: "German" };

/**
 * The full system prompt for one agent in one conversation. Edit this to change how every agent behaves.
 * `passages` come from the knowledge library; `languages` are the languages of the library this agent may use.
 */
export function buildInstructions(
  agent: Agent,
  settings: Settings,
  convo: Conversation,
  mode: "reply" | "draft",
  contact?: Contact,
  passages: Passage[] = [],
  languages: string[] = [],
) {
  const hasLibrary = languages.length > 0 || passages.length > 0;
  const lastCustomer = [...convo.messages].reverse().find((m) => m.author === "customer")?.text ?? "";
  const customerLang = lastCustomer ? detectLanguage(lastCustomer) : "other";
  const otherLangs = languages.filter((l) => l !== customerLang && LANGUAGE_NAME[l]).map((l) => LANGUAGE_NAME[l]);
  const known = contact
    ? [contact.name && `name: ${contact.name}`, contact.email && `email: ${contact.email}`, contact.phone && `phone: ${contact.phone}`, contact.tags.length && `tags: ${contact.tags.join(", ")}`]
        .filter(Boolean)
        .join(", ")
    : "";
  const role = ROLE_TEMPLATES[agent.role];
  return [
    `You are ${agent.name}, the ${role.label} for ${settings.businessName || "this business"}.`,
    `You are replying to a customer's DMs on ${CHANNEL_LABEL[convo.channel]}.`,
    agent.goal && `Your goal: ${agent.goal}`,
    "",
    "## How you work",
    agent.instructions || "Be helpful and honest.",
    "",
    "## Style",
    `- Tone: ${TONE[agent.tone]}.`,
    "- Write like a DM: 1-3 short sentences, plain text, no markdown, no lists, no headings.",
    "- Ask at most one question per message.",
    "- Always reply in the same language the customer writes in.",
    "- Only state facts found in the business info or your knowledge below. Never invent prices, policies, discounts or links.",
    "- You only see text. For [Photo], [Video] or [Voice message], say you can't open it here and ask them to describe it in words.",
    mode === "reply" && "- If someone asks whether you're a bot or an AI, say yes, you're an AI assistant, and offer to get a person.",
    mode === "reply"
      ? "- If you can't help, the customer asks for a person, or they are upset, call handoff_to_human and tell them a teammate will reply here."
      : "- You are writing a DRAFT for a human teammate to review and send. Do not mention being an AI.",
    "",
    "## Lead",
    `Current stage: ${STAGE_LABEL[convo.stage]}.`,
    convo.notes && `What we know so far: ${convo.notes}`,
    known && `Contact details on file: ${known}. Don't ask for these again.`,
    mode === "reply" && "When you learn something important or the stage changes, call update_lead.",
    agent.link && `\n${role.linkLabel}: ${agent.link}`,
    ...(settings.booking.enabled && mode === "reply"
      ? [
          "",
          "## Booking calls",
          `You can book a ${settings.booking.title} yourself, on the business's calendar (${settings.booking.timeZone}).`,
          "- When the lead is ready for a call, call find_times. The customer sees the times as buttons, so just say a few words about them.",
          "- When they pick a time, make sure you have their email (ask if not), then call book_time with the time exactly as offered.",
          "- Never make up times. If none fit, call find_times with the day they want.",
          `- Stage "Call booked" is set for you when book_time succeeds.`,
        ]
      : []),
    "",
    "## Business info",
    settings.businessInfo || "(none provided)",
    agent.knowledge && `\n## Your extra knowledge\n${agent.knowledge}`,
    hasLibrary && "\n## Knowledge library rules",
    hasLibrary &&
      "Answer only from the business info, your knowledge, or library passages. If business info and a passage disagree, business info is right. If nothing covers it, hand off.",
    hasLibrary && mode === "reply" && "If the passages below don't answer the question, call search_knowledge with different words before handing off.",
    hasLibrary &&
      mode === "reply" &&
      otherLangs.length > 0 &&
      `If the passages don't answer and the library is in ${otherLangs.join(" or ")}, call search_knowledge with the question translated into ${otherLangs[0]}. Still reply in the customer's language.`,
    passages.length > 0 && "\n## From your knowledge library",
    ...passages.map((p) => `### ${p.url ? `[${p.title}](${p.url})` : p.title}\n${p.text}`),
  ]
    .filter((line): line is string => typeof line === "string") // drop the optional lines that were false/empty
    .join("\n");
}
