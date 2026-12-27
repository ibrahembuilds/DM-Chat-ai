import { z } from "zod";
import { DELETE as disconnectChannel, GET as getChannels, POST as postChannel } from "@/app/api/channels/route";
import { GET as getGoogle } from "@/app/api/google/route";
import { POST as createSheet } from "@/app/api/google/sheets/route";
import { GET as getModels } from "@/app/api/providers/models/route";
import { GET as getProviders } from "@/app/api/providers/route";
import { POST as switchModel } from "@/app/api/providers/use/route";
import { GET as getSettings, PUT as putSettings } from "@/app/api/settings/route";
import { isTimeZone } from "../../booking/time";
import type { PublicChannels } from "../../channels/connect";
import { readDb } from "../../store";
import type { Agent, BookingSettings, Channel, MetaChannel, Settings, Weekday } from "../../types";
import { CHANNEL_LABEL, META_CHANNELS } from "../../types";
import { call, camel, find, tool, ToolError, type Tool, type ToolContext } from "./kit";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour times like 09:00");
const open = z.array(z.strictObject({ start: time, end: time })).max(4).optional();
const agentId = z.string().nullable().optional();

const show = ({ booking, businessName, businessInfo, autopilot, channelAgents, widgetColor, widgetGreeting }: Settings) => ({
  businessName,
  businessInfo,
  autopilot,
  channelAgents,
  widgetColor,
  widgetGreeting,
  booking: { ...booking, hours: Object.fromEntries(DAYS.map((d, i) => [d, booking.hours[i as Weekday]])) },
});

export const settingsTools: Tool[] = [
  tool({
    name: "get_settings",
    title: "Read settings",
    kind: "read",
    description: "Business name and info (the facts every agent uses), autopilot, which agent answers which channel, the website chat, and booking hours and rules.",
    input: z.strictObject({}),
    run: async (_, ctx) => show(await call<Settings>(ctx, getSettings)),
  }),
  tool({
    name: "update_settings",
    title: "Change settings",
    kind: "write",
    description: "Send only what should change. Changes apply to the next customer message. The answer includes the old values, so you can put them back.",
    input: z.strictObject({
      business_name: z.string().trim().min(1).max(100).optional(),
      business_info: z.string().max(50_000).optional().describe("Facts for every agent: services, prices, hours, policies, links. Replaces all of it, so read it first. Only true facts from the owner"),
      autopilot: z.boolean().optional().describe("Master switch. Off: agents only write drafts and nobody gets an automatic answer"),
      channel_agents: z
        .strictObject({ instagram: agentId, messenger: agentId, whatsapp: agentId, website: agentId, email: agentId })
        .optional()
        .describe("Which agent answers new chats on each channel (an id from list_agents), or null for the owner"),
      widget_color: z.string().regex(/^#[0-9a-f]{6}$/i, "Use a color like #1f6feb").optional(),
      widget_greeting: z.string().max(300).optional().describe("First message in the website chat"),
      booking: z
        .strictObject({
          enabled: z.boolean().optional().describe("The public booking page"),
          title: z.string().trim().min(1).max(80).optional(),
          slug: z.string().max(60).optional().describe("The page's address: /book/<slug>"),
          time_zone: z.string().max(60).optional().describe("e.g. Asia/Dubai"),
          length_min: z.number().int().min(5).max(240).optional(),
          gap_min: z.number().int().min(0).max(120).optional().describe("Free minutes around each call"),
          notice_hours: z.number().int().min(0).max(720).optional().describe("Nobody can book sooner than this"),
          days_ahead: z.number().int().min(1).max(365).optional(),
          hours: z.strictObject(Object.fromEntries(DAYS.map((d) => [d, open])) as Record<(typeof DAYS)[number], typeof open>).optional().describe('e.g. { "monday": [{ "start": "09:00", "end": "17:00" }], "sunday": [] }. Days you leave out stay as they are'),
          questions: z.array(z.strictObject({ id: z.string().optional(), label: z.string().min(1).max(200), required: z.boolean().default(false) })).max(10).optional().describe("Extra questions on the page. The complete list"),
          reminders: z.boolean().optional(),
          notify_me: z.boolean().optional().describe("Email the owner about new and cancelled calls"),
        })
        .optional(),
    }),
    async run({ booking, ...rest }, ctx) {
      const db = readDb();
      for (const a of Object.values(rest.channel_agents ?? {})) if (a) find(db.agents, a, "agent", "list_agents");
      if (booking?.time_zone && !isTimeZone(booking.time_zone)) throw new ToolError(`"${booking.time_zone}" isn't a time zone. Use a name like Asia/Dubai or Europe/London.`);
      for (const [day, windows] of Object.entries(booking?.hours ?? {})) if (windows?.some((w) => w.start >= w.end)) throw new ToolError(`${day}: the end has to be after the start.`);
      const patch = camel<Partial<Settings>>(rest);
      if (booking) {
        const { hours, ...b } = booking;
        const byDay = hours && Object.fromEntries(Object.entries(hours).flatMap(([d, v]) => (v ? [[DAYS.indexOf(d as (typeof DAYS)[number]), v]] : [])));
        patch.booking = { ...camel(b), ...(byDay ? { hours: byDay } : {}) } as BookingSettings;
      }
      if (!Object.keys(patch).length) throw new ToolError("Say what to change.");
      const old = structuredClone(show(db.settings)) as Record<string, unknown>;
      const saved = show(await call<Settings>(ctx, putSettings, { method: "PUT", body: patch }));
      return { settings: saved, before: Object.fromEntries(Object.keys(patch).map((k) => [k, old[k]])) };
    },
  }),
  tool({
    name: "list_channels",
    title: "List connected channels",
    kind: "read",
    description: "Instagram, Messenger, WhatsApp, website chat, email and Google: what's connected, whether messages arrive, and any problem. Connecting an account needs its keys, so the owner does that in the app under Channels.",
    input: z.strictObject({}),
    async run(_, ctx) {
      const { instagram, messenger, whatsapp } = await call<PublicChannels>(ctx, getChannels);
      const { connected, canSheets, canReadMail, email, error } = await call<{ connected: boolean; canSheets: boolean; canReadMail: boolean; email: string | null; error: string | null }>(ctx, getGoogle);
      const row = (ch: Channel, c: PublicChannels["instagram"]) => ({ channel: ch, connected: Boolean(c), ...(c ? { name: c.name, through: c.composio ? "Composio" : "Meta", connectedAt: c.connectedAt, lastMessageAt: c.lastEventAt, problem: c.error ?? c.subscribeError, tokenExpiresAt: c.expiresAt, ...(c.composio ? { monthlyCalls: c.composio.monthlyCalls, callsToday: c.composio.callsToday } : {}) } : {}) });
      return { channels: [row("instagram", instagram), row("messenger", messenger), row("whatsapp", whatsapp)], google: { connected, email, sheets: canSheets, readsMail: canReadMail, problem: error }, answeredBy: readDb().settings.channelAgents };
    },
  }),
  tool({
    name: "manage_channel",
    title: "Check or disconnect a channel",
    kind: "delete",
    description: "check looks for new Instagram messages now (Composio connections). resubscribe asks Meta to send its messages again when they stopped. set_monthly_calls changes how many Composio calls a month it may use. disconnect removes the account: the owner needs its keys again to reconnect.",
    input: z.strictObject({ channel: z.enum(META_CHANNELS as [MetaChannel, ...MetaChannel[]]), action: z.enum(["check", "resubscribe", "set_monthly_calls", "disconnect"]), monthly_calls: z.number().int().min(1).optional() }),
    async run(i, ctx) {
      if (i.action === "set_monthly_calls" && !i.monthly_calls) throw new ToolError("Say how many calls a month: monthly_calls.");
      if (i.action === "disconnect") {
        if (!readDb().channels[i.channel]) throw new ToolError(`${CHANNEL_LABEL[i.channel]} isn't connected.`);
        await call(ctx, disconnectChannel, { method: "DELETE", query: { channel: i.channel } });
        return { disconnected: i.channel };
      }
      const action = i.action === "resubscribe" ? "subscribe" : i.action === "check" ? "check" : "pace";
      const r = await call<PublicChannels & { found?: number }>(ctx, postChannel, { body: { channel: i.channel, action, monthlyCalls: i.monthly_calls } });
      return { ...(r.found === undefined ? {} : { newMessages: r.found }), channel: r[i.channel] };
    },
  }),
  tool({
    name: "list_ai_connections",
    title: "List AI connections",
    kind: "read",
    description: "Which AI accounts are connected and which model each agent uses. With provider_id it also lists the models that account can use. New keys are added by the owner in the app, under Settings.",
    input: z.strictObject({ provider_id: z.string().optional() }),
    async run(i, ctx) {
      const { providers } = await call<{ providers: object[] }>(ctx, getProviders);
      return {
        connections: providers,
        agents: readDb().agents.map((a: Agent) => ({ id: a.id, name: a.name, providerId: a.providerId, model: a.model || null })),
        ...(i.provider_id ? await call<object>(ctx, getModels, { query: { id: i.provider_id } }) : {}),
      };
    },
  }),
  tool({
    name: "use_ai_model",
    title: "Put agents on an AI model",
    kind: "write",
    description: "Sends the model one short message and, only if it answers, switches the agents to it.",
    input: z.strictObject({ provider_id: z.string().min(1), model: z.string().max(200).optional().describe("Model id, from list_ai_connections with provider_id"), agent_ids: z.array(z.string()).min(1).optional().describe("Leave out for every agent") }),
    run(i, ctx: ToolContext) {
      i.agent_ids?.forEach((a) => find(readDb().agents, a, "agent", "list_agents"));
      return call(ctx, switchModel, { body: camel(i) });
    },
  }),
  tool({
    name: "create_google_sheet",
    title: "Create a Google Sheet for leads",
    kind: "write",
    description: "Makes a new sheet with a header row in the owner's Google Drive, for the sheet step of an automation. Put the sheet_id and sheet_url it answers with into that step. Google must be connected.",
    input: z.strictObject({ title: z.string().trim().min(1).max(100) }),
    run: (i, ctx) => call(ctx, createSheet, { body: i }),
  }),
];
