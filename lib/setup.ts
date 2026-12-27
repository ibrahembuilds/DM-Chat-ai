import { agentIsLive } from "./ai/run-agent";
import { passwordEnabled } from "./auth";
import { googleReady } from "./booking/calendar";
import { backupDb, updateDb } from "./store";
import type { Db } from "./types";
import { META_CHANNELS } from "./types";

// The "Get started" checklist: what a new owner still has to do, worked out from the data itself.

export type SetupStep = { id: string; title: string; body: string; href: string; action: string; done: boolean; optional?: boolean };

export function setupStatus(db: Db, knowledgeSources: number) {
  const info = db.settings.businessInfo.trim();
  const steps: SetupStep[] = [
    {
      id: "business",
      title: "Tell your agents about your business",
      body: "Replace the sample facts with yours: what you sell, prices, hours, policies, links.",
      href: "/settings#business",
      action: "Edit business info",
      done: Boolean(info) && !/^sample business/i.test(info),
    },
    {
      id: "ai",
      title: "Connect your AI",
      body: "Continue with your ChatGPT plan, paste an OpenAI, Anthropic, OpenRouter or DeepSeek key, or connect an agent you built yourself. Until then, agents only give simple demo replies.",
      href: "/settings#ai",
      action: "Connect AI",
      // A saved key alone changes nothing: an agent that's switched on has to use it.
      done: db.agents.some((a) => a.enabled && agentIsLive(db, a)),
    },
    {
      id: "test",
      title: "Send a test message",
      body: "Play the customer and watch your agent reply. Nothing reaches real customers.",
      href: "/channels#test",
      action: "Open test console",
      done: Boolean(db.settings.setup?.tested),
    },
    {
      id: "website",
      title: "Go live where your customers write",
      body: "Connect Instagram, Messenger or WhatsApp, or add the chat to your website with one line of code.",
      href: "/channels",
      action: "Connect a channel",
      done: META_CHANNELS.some((c) => db.channels[c]) || db.conversations.some((c) => c.channel === "website" && c.visitorId),
    },
    {
      id: "knowledge",
      title: "Teach your agents from your website or PDFs",
      body: "Agents answer from your own pages and hand you anything they can't.",
      href: "/knowledge",
      action: "Add a source",
      done: knowledgeSources > 0,
      optional: true,
    },
    {
      id: "google",
      title: "Connect Google for booking and email",
      body: "Agents book calls on your calendar and send confirmations from your Gmail.",
      href: "/settings#google",
      action: "Connect Google",
      done: googleReady(db),
      optional: true,
    },
    {
      id: "password",
      title: "Before going online: set a password",
      body: "Without one, anyone with the link can read your chats. Customers' pages never ask for it.",
      href: "/settings#security",
      action: "Set a password",
      done: passwordEnabled(),
      optional: true,
    },
    {
      id: "https",
      title: "Before going online: use a secure web address",
      body: "Put the app on an https address (e.g. https://chat.yourbusiness.com) and enter it in Settings → Booking, so links in emails work.",
      href: "/settings#booking",
      action: "Add the address",
      done: (db.settings.booking.siteUrl || process.env.DMAICHAT_URL || "").startsWith("https://"),
      optional: true,
    },
  ];
  const required = steps.filter((s) => !s.optional);
  return {
    steps,
    required: required.length,
    doneRequired: required.filter((s) => s.done).length,
    done: steps.filter((s) => s.done).length,
    dismissed: Boolean(db.settings.setup?.dismissed),
  };
}

export type SetupStatus = ReturnType<typeof setupStatus>;

/** The owner tried a test message (test console or Agents → Test). */
export function markTested() {
  updateDb((db) => {
    if (db.settings.setup?.tested) return;
    db.settings.setup = { ...db.settings.setup, tested: true };
  });
}

/**
 * Removes chats, contacts and bookings (the sample ones, or a messy test run) and keeps everything you set up:
 * agents, automations, settings, AI keys, Google and the knowledge library. Saves a backup copy first.
 */
export function startFresh() {
  const backup = backupDb("before-start-fresh");
  updateDb((db) => {
    db.conversations = [];
    db.contacts = [];
    db.bookings = [];
  });
  return { backup };
}
