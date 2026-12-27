import { BookingError, createBooking } from "../booking/book";
import { calendarFor } from "../booking/calendar";
import { emailIn } from "../contacts";
import { label, offerTimes, resolveTime, type BookingMode } from "../booking/chat";
import { searchKnowledge } from "../knowledge/search";
import { detectLanguage, tokenize } from "../knowledge/text";
import type { Agent, Contact, Conversation, Db, Settings } from "../types";
import type { AgentResult } from "./run-agent";

// Demo mode: lets anyone try the app with no API key. It is intentionally simple:
// it matches the customer's words against your business info, then the knowledge library,
// and setters follow a short script.

const STOP = new Set(
  "a an and are as at be but by can do does for from have hi hello how i if in is it me my of on or our please so that the there this to us we what when where which who why will with you your yours hey thanks thank just get got".split(
    " ",
  ),
);

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9$#\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => w.replace(/s$/, ""));

// "open" matches "opening", "ship" matches "shipping".
const related = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

const WANTS_HUMAN = /\b(human|person|real|someone|manager|refund|angry|complain)\b/i;
const BOOKED = /\b(booked|scheduled|done|see you|just bought|purchased|paid|ordered)\b/i;
// The whole message is just a hello or a thank-you.
const GREETING = /^\s*(hi+|hello|hey+|hiya|yo|good (morning|afternoon|evening)|salam|salaam|assalam\S*|hola|bonjour|hallo|مرحبا|اهلا|أهلا|السلام عليكم|هلا)(\s+(there|everyone|team|all))?[\s!.,?👋😊🙂]*$/i;
const THANKS = /^\s*(thanks?|thank you|thx|ty|cheers|شكرا|شكراً)(\s+(a lot|so much|very much|again))?[\s!.,🙏😊]*$/i;

export function bestFact(question: string, ...sources: string[]) {
  return bestFactScored(question, ...sources).fact;
}

/** The business-info line that matches the question best, and how many of the question's words it covers. */
function bestFactScored(question: string, ...sources: string[]) {
  const q = [...new Set(words(question))];
  let fact = "";
  let score = 0;
  for (const line of sources.join("\n").split(/\n+/).map((l) => l.trim())) {
    if (!line || /^sample business/i.test(line)) continue;
    const w = words(line);
    const s = q.filter((x) => w.some((y) => related(x, y))).length;
    if (s > score) [fact, score] = [line, s];
  }
  return { fact, score };
}

/** How many of the question's words appear in the text (any language). */
const coverage = (question: string, text: string) => {
  const t = new Set(tokenize(text));
  return new Set(tokenize(question).filter((x) => t.has(x))).size;
};

/** The one or two sentences of a passage that share the most words with the question (any language). */
function bestSentences(question: string, text: string): string {
  const q = new Set(tokenize(question));
  const sentences = text.split(/(?<=[.!?؟。！？])\s+|\n+/).map((s) => s.replace(/^#+\s*/, "").trim()).filter(Boolean);
  const scored = sentences.map((s, i) => ({ s, i, score: tokenize(s).filter((t) => q.has(t)).length }));
  const top = scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 2).sort((a, b) => a.i - b.i);
  return (top.length ? top.map((x) => x.s) : sentences.slice(0, 1)).join(" ").slice(0, 400);
}

export function demoReply(agent: Agent, settings: Settings, convo: Conversation, mode: "reply" | "draft"): AgentResult {
  const customerMsgs = convo.messages.filter((m) => m.author === "customer");
  const last = customerMsgs.at(-1)?.text ?? "";
  const base = { demo: true, handoff: false } as const;

  if (mode === "reply" && WANTS_HUMAN.test(last)) {
    return { ...base, text: "Thanks for telling me. I'm getting a teammate for you now, and they'll reply right here. 🙌", handoff: true, handoffReason: "Customer asked for a person or a refund." };
  }

  if (agent.role === "setter") {
    if (BOOKED.test(last)) return { ...base, text: "Amazing, you're all set! 🎉 You'll get a confirmation email with everything you need.", stage: "booked" };
    const turn = customerMsgs.length;
    if (turn <= 1) return { ...base, text: "Hey! Thanks for reaching out 🙌 What's the main goal you're working on right now?" };
    if (turn === 2) return { ...base, text: "Love that. What's been the hardest part about getting there so far?", note: `Goal: ${last.slice(0, 120)}` };
    return {
      ...base,
      text: `Totally get it. It sounds like a plan built for you could really help. Want to grab a free 15-min call to map it out?${agent.link ? ` ${agent.link}` : ""}`,
      stage: "qualified",
    };
  }

  if (agent.role === "sales" && BOOKED.test(last)) {
    return { ...base, text: "Thank you so much! 🎉 Check your email for your receipt and next steps.", stage: "won" };
  }

  // Small talk gets a friendly answer, not a handoff.
  const arabic = detectLanguage(last) === "ar";
  if (GREETING.test(last)) {
    return { ...base, text: arabic ? "أهلاً! 👋 كيف أستطيع مساعدتك اليوم؟" : `Hi! 👋 How can I help you today?` };
  }
  if (THANKS.test(last)) return { ...base, text: arabic ? "العفو! 😊" : "You're welcome! 😊 Anything else I can help with?" };

  // Business info wins unless a library passage covers more of the question.
  const best = bestFactScored(last, settings.businessInfo, agent.knowledge);
  const found = searchKnowledge(customerMsgs.slice(-2).map((m) => m.text).join(" "), { agentId: agent.id, k: 1 })[0];
  const passage = found && bestSentences(last, found.text);
  const useLibrary = Boolean(passage) && (!best.fact || coverage(last, passage!) > best.score);
  const fact = useLibrary ? "" : best.fact;
  const hit = useLibrary ? found : undefined;
  const answer = fact || (hit && passage);
  if (answer) {
    const link = agent.role === "sales" && agent.link ? ` You can get it here: ${agent.link}` : "";
    return {
      ...base,
      text: `Great question! ${answer}${link}`,
      stage: agent.role === "sales" && link ? "qualified" : undefined,
      ...(hit && !fact ? { sources: [{ title: hit.title, ...(hit.url ? { url: hit.url } : {}) }] } : {}),
    };
  }
  if (mode === "draft") return { ...base, text: "Thanks for reaching out! Let me check on that and get right back to you." };
  return { ...base, text: "Good question! Let me get a teammate to confirm that for you.", handoff: true, handoffReason: "The answer isn't in the business info." };
}

/**
 * Demo setters book calls in the chat when booking is on: offer three times as buttons,
 * get the email, book the one they tapped. Returns null when this turn isn't about booking.
 */
export async function demoBooking(db: Db, agent: Agent, convo: Conversation, contact: Contact | undefined, mode: BookingMode): Promise<AgentResult | null> {
  if (agent.role !== "setter" || !db.settings.booking.enabled) return null;
  const said = convo.messages.filter((m) => m.author === "customer").map((m) => m.text);
  const last = said.at(-1) ?? "";
  if (WANTS_HUMAN.test(last)) return null;
  const base = { demo: true, handoff: false } as const;
  const zone = db.settings.booking.timeZone;
  const port = calendarFor(db, mode.calendar);

  if (convo.stage === "booked") return { ...base, text: "You're all set! See you on the call. Anything else I can help with before then?" };

  const book = async (start: string, email: string): Promise<AgentResult> => {
    try {
      const b = await createBooking(db, port, { start, name: contact?.name || convo.customer, email, contactId: contact?.id, conversationId: convo.id, source: "chat", test: mode.test });
      return { ...base, text: `You're booked for ${label(db, start)} (${zone}) 🎉 The details are on their way to ${b.email}.`, stage: "booked", booking: b };
    } catch (err) {
      if (!(err instanceof BookingError)) throw err;
      const times = await offerTimes(db, port);
      return { ...base, text: `${err.message} Here are a few other times:`, options: times.map((t) => label(db, t)) };
    }
  };

  const picked = await resolveTime(db, port, last);
  if (picked) {
    const email = contact?.email || emailIn(last);
    if (email) return book(picked, email);
    return { ...base, text: `Great, ${label(db, picked)} it is! What's the best email to send the invite to?` };
  }
  const email = emailIn(last);
  const earlier = email && said.length > 1 ? await resolveTime(db, port, said.at(-2)!) : null;
  if (email && earlier) return book(earlier, email);

  if (said.length >= 3) {
    const times = await offerTimes(db, port);
    if (times.length === 0) return null; // nothing free: the script shares the booking link instead
    return {
      ...base,
      text: `Totally get it. A quick call would help us map out a plan for you. Here are a few times that work (${zone}), pick one 👇`,
      options: times.map((t) => label(db, t)),
      stage: "qualified",
    };
  }
  return null;
}
