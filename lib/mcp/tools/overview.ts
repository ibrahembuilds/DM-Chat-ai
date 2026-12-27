import { z } from "zod";
import { GET as getSetup, POST as postSetup } from "@/app/api/setup/route";
import { GET as getStats } from "@/app/api/stats/route";
import { problemsOf, shadowedBy } from "../../flows";
import type { SetupStatus } from "../../setup";
import { readDb } from "../../store";
import { CHANNEL_LABEL, META_CHANNELS } from "../../types";
import { call, clip, tool, type Tool } from "./kit";

interface Stats {
  kpis: Record<string, number>;
  stages: Record<string, number>;
  channels: Record<string, number>;
  days: { date: string; customer: number; automated: number }[];
  automations: unknown[];
  agents: unknown[];
}

export const overviewTools: Tool[] = [
  tool({
    name: "get_overview",
    title: "Overview",
    kind: "read",
    description: "Start here. The state of the business inbox: chats waiting for the owner, what's connected, what's broken or not set up yet, and the numbers for all chats plus messages per day for two weeks.",
    input: z.strictObject({}),
    async run(_, ctx) {
      const [stats, setup] = await Promise.all([call<Stats>(ctx, getStats), call<SetupStatus>(ctx, getSetup)]);
      const db = readDb();
      const attention: string[] = [];
      for (const ch of META_CHANNELS) {
        const c = db.channels[ch];
        if (c?.error || c?.subscribeError) attention.push(`${CHANNEL_LABEL[ch]}: ${c.error ?? c.subscribeError}`);
      }
      if (db.google.error) attention.push(`Google: ${db.google.error}`);
      if (!db.settings.autopilot) attention.push("Autopilot is off: agents only write drafts, nobody gets an automatic answer.");
      for (const a of db.agents) if (a.enabled && !a.providerId) attention.push(`${a.name} has no AI connected, so real customers' chats go to the owner instead.`);
      for (const a of db.automations.filter((x) => x.enabled)) {
        for (const p of problemsOf(a, db.agents)) if (p.level === "fix") attention.push(`Automation "${a.name}" is on, but: ${p.text}`);
        const first = shadowedBy(a, db.automations);
        if (first) attention.push(`Automation "${a.name}" never runs: "${first.name}" answers the same messages first.`);
      }
      return {
        business: db.settings.businessName,
        autopilot: db.settings.autopilot,
        needsAttention: attention,
        waitingForOwner: db.conversations
          .filter((c) => c.status === "needs_you")
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .slice(0, 10)
          .map((c) => ({ chatId: c.id, customer: c.customer, channel: c.channel, unread: c.unread, updatedAt: c.updatedAt, last: clip(c.messages.at(-1)?.text ?? "", 160) })),
        notSetUpYet: setup.steps.filter((s) => !s.done).map((s) => ({ step: s.title, why: s.body, optional: Boolean(s.optional) })),
        ...stats,
      };
    },
  }),
  tool({
    name: "start_fresh",
    title: "Delete all chats, contacts and bookings",
    kind: "delete",
    description: "Deletes every chat, contact and booking, after saving a backup on the server. Meant for clearing the sample data once, before going live. Agents, automations, knowledge and settings stay. Only when the owner clearly asked for exactly this.",
    input: z.strictObject({ confirm: z.literal("delete everything").describe('Type "delete everything" to confirm') }),
    run: (_, ctx) => call(ctx, postSetup, { body: { action: "start-fresh" } }),
  }),
];
