import { connection } from "next/server";
import { cachedJson } from "@/lib/http";
import { readDb } from "@/lib/store";
import type { Channel, Stage } from "@/lib/types";
import { CHANNELS, STAGES } from "@/lib/types";

/** Numbers for the Overview page. Everything is computed from the data you already have. */
export async function GET(req: Request) {
  await connection();
  return cachedJson(req, () => {
    const db = readDb();
    const convos = db.conversations;
    const stages = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
    const channels = Object.fromEntries(CHANNELS.map((c) => [c, 0])) as Record<Channel, number>;
    let autoHandled = 0;
    for (const c of convos) {
      stages[c.stage] += 1;
      channels[c.channel] += 1;
      if (c.status !== "needs_you" && !c.messages.some((m) => m.author === "you")) autoHandled += 1;
    }

    // Messages per day for the last 14 days: what customers sent vs what was answered automatically.
    const days: { date: string; customer: number; automated: number }[] = [];
    const index = new Map<string, number>();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
      index.set(d, days.length);
      days.push({ date: d, customer: 0, automated: 0 });
    }
    for (const c of convos) {
      for (const m of c.messages) {
        const i = index.get(m.at.slice(0, 10));
        if (i === undefined) continue;
        if (m.author === "customer") days[i].customer += 1;
        else if (m.author === "agent" || m.author === "automation") days[i].automated += 1;
      }
    }

    return {
      kpis: {
        conversations: convos.length,
        needsYou: convos.filter((c) => c.status === "needs_you").length,
        autoHandledPct: convos.length ? Math.round((autoHandled / convos.length) * 100) : 0,
        qualified: stages.qualified + stages.booked + stages.won,
        booked: stages.booked,
        won: stages.won,
        contacts: db.contacts.length,
        emails: db.contacts.filter((c) => c.email).length,
      },
      stages,
      channels,
      days,
      automations: db.automations
        .map((a) => ({ id: a.id, name: a.name, enabled: a.enabled, fired: a.fired, nodes: a.steps.length }))
        .sort((a, b) => b.fired - a.fired),
      agents: db.agents.map((a) => {
        const chats = convos.filter((c) => c.agentId === a.id);
        return {
          id: a.id,
          name: a.name,
          color: a.color,
          chats: chats.length,
          wins: chats.filter((c) => c.stage === "booked" || c.stage === "won").length,
          handoffs: chats.filter((c) => c.status === "needs_you").length,
        };
      }),
    };
  });
}
