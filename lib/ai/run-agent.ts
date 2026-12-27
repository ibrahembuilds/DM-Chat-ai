import { generateText, isStepCount, tool, type ModelMessage } from "ai";
import { z } from "zod";
import { BookingError, createBooking } from "../booking/book";
import { calendarFor } from "../booking/calendar";
import { label, offerTimes, resolveTime, timesNamed, upcomingTimes, type BookingMode } from "../booking/chat";
import { libraryLanguages, searchKnowledge } from "../knowledge/search";
import type { Passage } from "../knowledge/types";
import { KNOWLEDGE_LIMITS } from "../knowledge/types";
import type { Agent, Booking, Contact, Conversation, Db, Stage } from "../types";
import { STAGES } from "../types";
import { demoBooking, demoReply } from "./demo";
import { aiErrorText } from "./errors";
import { callExternalAgent, externalRequest } from "./external";
import { buildInstructions } from "./prompt";
import { languageModel } from "./providers";
import { dmText } from "./text";

export interface AgentResult {
  text: string;
  handoff: boolean;
  handoffReason?: string;
  stage?: Stage;
  note?: string;
  /** Contact details the agent learned (saved on the contact). */
  contact?: { name?: string; email?: string; phone?: string };
  /** Knowledge library passages given to the agent (prompt + search_knowledge), shown under the reply. */
  sources?: { title: string; url?: string }[];
  /** Tap-to-answer buttons sent with the reply (free times from find_times). */
  options?: string[];
  /** A call the agent booked in this turn. */
  booking?: Booking;
  demo: boolean;
  error?: string;
}

/** Unique titles/URLs of the passages, in order. */
function sourcesOf(passages: Passage[]) {
  const seen = new Map<string, { title: string; url?: string }>();
  for (const p of passages) {
    const key = p.url ?? p.title;
    if (!seen.has(key)) seen.set(key, { title: p.title, ...(p.url ? { url: p.url } : {}) });
  }
  return [...seen.values()];
}

function history(convo: Conversation): ModelMessage[] {
  return convo.messages
    .filter((m) => m.author !== "system")
    .map((m) =>
      m.author === "customer"
        ? { role: "user" as const, content: m.context ? `(${m.context}) ${m.text}` : m.text }
        : { role: "assistant" as const, content: m.text },
    );
}

/** How long one reply may take. Without a limit, a provider that hangs would leave the customer waiting forever. */
const REPLY_TIMEOUT = { totalMs: 90_000, stepMs: 60_000 };

/** Is this agent connected to a real model, or running in demo mode? */
export function agentIsLive(db: Pick<Db, "providers">, agent: Agent) {
  return Boolean(agent.providerId && agent.model && db.providers.some((p) => p.id === agent.providerId));
}

/**
 * Runs one agent turn. "reply" can use tools (hand off, update the lead) and is sent to the customer.
 * "draft" just writes text for a human to review.
 */
export async function runAgent(
  db: Db,
  agent: Agent,
  convo: Conversation,
  mode: "reply" | "draft" = "reply",
  contact?: Contact,
  /** Real channels pass { calendar: "live" }. Everything else (tests) can't create real bookings. */
  booking: BookingMode = { calendar: "dry" },
): Promise<AgentResult> {
  const provider = db.providers.find((p) => p.id === agent.providerId);
  if (!provider || !agent.model) {
    const booked = mode === "reply" ? await demoBooking(db, agent, convo, contact, booking) : null;
    return booked ?? demoReply(agent, db.settings, convo, mode);
  }

  if (provider.kind === "webhook") {
    try {
      const r = await callExternalAgent(provider, externalRequest(agent, db.settings, convo, mode, contact, booking.calendar === "dry" || Boolean(booking.test)));
      return { ...r, demo: false };
    } catch (err) {
      return { text: "", handoff: true, demo: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  // Knowledge library: the passages that best match the customer's last two messages.
  const query = convo.messages.filter((m) => m.author === "customer").slice(-2).map((m) => m.text).join(" ");
  const passages = searchKnowledge(query, { agentId: agent.id });
  const languages = libraryLanguages(agent.id);
  const used: Passage[] = [...passages];

  const result: AgentResult = { text: "", handoff: false, demo: false };
  // Built only if the agent uses a booking tool.
  let calendar: ReturnType<typeof calendarFor> | undefined;
  const port = () => (calendar ??= calendarFor(db, booking.calendar));
  // Smaller models often make times up instead of asking the calendar, so every reply starts from real ones.
  let times: string[] = [];
  if (mode === "reply" && db.settings.booking.enabled) {
    times = await upcomingTimes(db, port()).then((t) => t.map((x) => label(db, x)), () => []);
  }
  try {
    const { text } = await generateText({
      model: languageModel(provider, agent.model),
      instructions: buildInstructions(agent, db.settings, convo, mode, contact, passages, languages, { times }),
      messages: history(convo),
      maxRetries: 1,
      timeout: REPLY_TIMEOUT,
      ...(mode === "reply" && {
        stopWhen: isStepCount(6),
        tools: {
          ...(languages.length > 0 && {
            search_knowledge: tool({
              description: "Search the business's knowledge library (website, PDFs, documents). Use other words, or the library's language, if the passages you have don't answer.",
              inputSchema: z.object({ query: z.string().describe("What to look for") }),
              execute: async ({ query }) => {
                const found = searchKnowledge(query, { agentId: agent.id, k: KNOWLEDGE_LIMITS.toolPassages });
                used.push(...found);
                return found.length ? found.map((p) => `### ${p.title}\n${p.text}`).join("\n\n") : "Nothing found in the library.";
              },
            }),
          }),
          ...(db.settings.booking.enabled && {
            find_times: tool({
              description: "Get the free times for a call from the business's calendar. Use it every time the customer asks for a call, an appointment or which times are free. They see the times as buttons.",
              inputSchema: z.object({ day: z.string().optional().describe("Only this day, as YYYY-MM-DD in the business's time zone") }),
              execute: async ({ day }) => {
                try {
                  const onDay = await offerTimes(db, port(), day);
                  const found = onDay.length ? onDay : await offerTimes(db, port());
                  result.options = found.map((t) => label(db, t));
                  if (!found.length) return "There are no free times at all right now. Tell them a teammate will get back to them, and call handoff_to_human.";
                  return `${onDay.length ? "Free times" : "Nothing free that day. The next free times"} (${db.settings.booking.timeZone}): ${result.options.join("; ")}. The customer sees these as buttons.`;
                } catch (err) {
                  return `The calendar can't be reached right now (${err instanceof Error ? err.message : "error"}). Share the booking link instead, if there is one.`;
                }
              },
            }),
            book_time: tool({
              description: "Book a call at one of the times you offered. Needs the customer's email.",
              inputSchema: z.object({
                time: z.string().describe("The time exactly as offered, e.g. 'Tue 1 Dec, 09:00'"),
                email: z.string().describe("The customer's email"),
                name: z.string().optional().describe("Their name, if you know it"),
              }),
              execute: async ({ time, email, name }) => {
                try {
                  const p = port();
                  const start = await resolveTime(db, p, time);
                  if (!start) return "That time isn't free any more. Call find_times and offer others.";
                  const b = await createBooking(db, p, {
                    start,
                    email,
                    name: name || contact?.name || convo.customer,
                    contactId: contact?.id,
                    conversationId: convo.id,
                    source: "chat",
                    test: booking.test,
                  });
                  result.booking = b;
                  result.stage = "booked";
                  result.options = undefined;
                  return `Booked for ${label(db, start)} (${db.settings.booking.timeZone}). ${b.meetUrl ? `Google Meet: ${b.meetUrl}. ` : ""}A confirmation email is on its way to ${b.email}. Tell the customer.`;
                } catch (err) {
                  if (err instanceof BookingError) return `${err.message} Call find_times and offer others.`;
                  return `Booking failed (${err instanceof Error ? err.message : "error"}). Apologize and hand off to a human.`;
                }
              },
            }),
          }),
          handoff_to_human: tool({
            description: "Pass the chat to a human teammate. Use when you can't help, the customer asks for a person, or they are upset.",
            inputSchema: z.object({ reason: z.string().describe("One short sentence for the teammate") }),
            execute: async ({ reason }) => {
              result.handoff = true;
              result.handoffReason = reason;
              return "A teammate has been notified. Tell the customer someone will reply here soon.";
            },
          }),
          update_lead: tool({
            description: "Save what you learned about this lead (summary, name, email, phone) and/or move them to a new stage.",
            inputSchema: z.object({
              stage: z.enum(STAGES as [Stage, ...Stage[]]).optional(),
              note: z.string().optional().describe("Short summary of what we know about this person"),
              name: z.string().optional().describe("Their real name, if they told you"),
              email: z.string().optional().describe("Their email, if they shared it"),
              phone: z.string().optional().describe("Their phone number, if they shared it"),
            }),
            execute: async ({ stage, note, name, email, phone }) => {
              if (stage) result.stage = stage;
              if (note) result.note = note;
              if (name || email || phone) result.contact = { ...result.contact, name, email, phone };
              return "Saved.";
            },
          }),
        },
      }),
    });
    result.text = dmText(text, agent.link);
    // Named a free time without the tool: they still get buttons to tap.
    if (!result.options?.length && !result.booking) result.options = timesNamed(result.text, times);
    if (!result.text && result.handoff) result.text = "Let me get a teammate to help with this. They'll reply right here shortly.";
    if (used.length) result.sources = sourcesOf(used);
    return result;
  } catch (err) {
    return { text: "", handoff: true, demo: false, error: aiErrorText(err) };
  }
}
