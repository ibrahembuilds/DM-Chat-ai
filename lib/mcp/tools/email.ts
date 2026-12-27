import { z } from "zod";
import { POST as audienceRoute } from "@/app/api/email/audience/route";
import { POST as campaignAction } from "@/app/api/email/campaigns/[id]/route";
import { DELETE as deleteCampaign, GET as getCampaigns, POST as postCampaign } from "@/app/api/email/campaigns/route";
import { GET as getEmail, PUT as putEmail } from "@/app/api/email/route";
import { POST as sequenceAction } from "@/app/api/email/sequences/[id]/route";
import { DELETE as deleteSequence, GET as getSequences, POST as postSequence } from "@/app/api/email/sequences/route";
import { DELETE as deleteTemplate, GET as getTemplates, POST as postTemplate } from "@/app/api/email/templates/route";
import { POST as testEmail } from "@/app/api/email/test/route";
import { readDb } from "../../store";
import type { Channel, EmailTemplate, Sequence, Stage } from "../../types";
import { CHANNELS, STAGES } from "../../types";
import { call, camel, find, tool, ToolError, type Tool } from "./kit";

const Audience = z.strictObject({
  tags: z.array(z.string()).max(20).default([]),
  stages: z.array(z.enum(STAGES as [Stage, ...Stage[]])).default([]),
  channels: z.array(z.enum(CHANNELS as [Channel, ...Channel[]])).default([]),
  match: z.enum(["any", "all"]).default("any").describe("any: people who match one of the filled-in filters. all: people who match every one"),
});
const Block = z.discriminatedUnion("type", [
  z.strictObject({ type: z.enum(["heading", "text"]), text: z.string().max(5000) }),
  z.strictObject({ type: z.literal("button"), text: z.string().max(100), url: z.string().max(2000) }),
  z.strictObject({ type: z.literal("image"), url: z.string().max(2000), alt: z.string().max(200).default("") }),
  z.strictObject({ type: z.literal("divider") }),
]);
const Step = z.strictObject({
  amount: z.number().int().min(0).max(365).describe("How long to wait after joining, or after the previous email. 0 = right away"),
  unit: z.enum(["minutes", "hours", "days"]),
  template_id: z.string().describe("From list_email_templates"),
});
const template = (key: string) => find(readDb().templates, key, "email template", "list_email_templates");

export const emailTools: Tool[] = [
  tool({
    name: "get_email_settings",
    title: "Email settings",
    kind: "read",
    description: "Which service sends email, the sender, the daily limit, how many went out today, and whether email is ready. Keys are never shown.",
    input: z.strictObject({}),
    run: (_, ctx) => call(ctx, getEmail),
  }),
  tool({
    name: "update_email_settings",
    title: "Change email settings",
    kind: "write",
    description: "Changes the sender, address, tracking, daily limit, or which service sends. Keys and passwords can only be entered in the app, under Settings → Email.",
    input: z.strictObject({
      provider: z.enum(["gmail", "resend", "brevo", "smtp"]).optional(),
      from_name: z.string().max(200).optional(),
      from_email: z.string().max(200).optional(),
      reply_to: z.string().max(200).optional(),
      address: z.string().max(300).optional().describe("Postal address shown at the bottom of campaigns. Many countries require one"),
      tracking: z.boolean().optional().describe("Count opens and clicks"),
      daily_limit: z.number().int().min(1).max(50_000).optional(),
    }),
    run: (i, ctx) => call(ctx, putEmail, { method: "PUT", body: camel(i) }),
  }),
  tool({
    name: "send_test_email",
    title: "Send a test email",
    kind: "send",
    description: 'Sends one real email, marked "[Test]", to the address you give. With a template it shows what that one looks like.',
    input: z.strictObject({ to: z.email(), template_id: z.string().optional() }),
    async run(i, ctx) {
      if (i.template_id) template(i.template_id);
      await call(ctx, testEmail, { body: camel(i) });
      return { sent: true, to: i.to };
    },
  }),
  tool({
    name: "list_email_templates",
    title: "List email templates",
    kind: "read",
    description: "Email templates with their subject and content blocks. Campaigns, sequences and the gmail step use them.",
    input: z.strictObject({}),
    run: async (_, ctx) => ({ templates: await call(ctx, getTemplates) }),
  }),
  tool({
    name: "save_email_template",
    title: "Create or change an email template",
    kind: "write",
    description: "Without an id it creates a template, with an id it changes that one. Send only what should change, but blocks always as the complete list. Texts may use {name}, {first name}, {business} and saved answers. Bulk emails get an unsubscribe link by themselves.",
    input: z.strictObject({
      id: z.string().optional(),
      name: z.string().trim().min(1).max(100).optional().describe("Only you see this"),
      subject: z.string().max(200).optional(),
      preview: z.string().max(200).optional().describe("Short line next to the subject in most inboxes"),
      blocks: z.array(Block).max(40).optional().describe("The email from top to bottom"),
    }),
    async run(i, ctx) {
      const before = i.id ? structuredClone(template(i.id)) : undefined;
      return { ...(await call<EmailTemplate>(ctx, postTemplate, { body: i })), ...(before ? { before } : {}) };
    },
  }),
  tool({
    name: "list_email_campaigns",
    title: "List email campaigns",
    kind: "read",
    description: "Campaigns (one email to many people) with their audience, status, and how many were sent, opened, clicked and unsubscribed.",
    input: z.strictObject({}),
    run: async (_, ctx) => ({ campaigns: await call(ctx, getCampaigns) }),
  }),
  tool({
    name: "save_email_campaign",
    title: "Create or change a campaign draft",
    kind: "write",
    description: "Saves a draft and says how many people it would reach. Nothing is sent: use send_email_campaign for that. Without filters it goes to everyone who can get email.",
    input: z.strictObject({ id: z.string().optional(), name: z.string().trim().min(1).max(100).optional(), template_id: z.string().optional(), audience: Audience.optional() }),
    async run(i, ctx) {
      if (i.template_id) template(i.template_id);
      const r = await call<{ campaign: { audience: unknown }; audience: number }>(ctx, postCampaign, { body: camel(i) });
      const who = await call<{ sample: string[]; tags: string[] }>(ctx, audienceRoute, { body: { audience: r.campaign.audience } });
      return { campaign: r.campaign, reaches: r.audience, forExample: who.sample, tagsInUse: who.tags };
    },
  }),
  tool({
    name: "send_email_campaign",
    title: "Send, schedule, pause or resume a campaign",
    kind: "send",
    description: "send emails everyone in the audience, and can't be undone. schedule does it at a set time. pause stops what hasn't gone out yet, resume carries on. Tell the owner how many people it reaches before sending.",
    input: z.strictObject({ id: z.string().min(1), action: z.enum(["send", "schedule", "pause", "resume"]), at: z.iso.datetime({ offset: true }).optional().describe("schedule: when") }),
    run: (i, ctx) => call(ctx, campaignAction, { params: { id: i.id }, body: { action: i.action, at: i.at } }),
  }),
  tool({
    name: "list_email_sequences",
    title: "List email sequences",
    kind: "read",
    description: "Sequences (a series of emails with waits in between), whether they're on, what starts them, and who is in them.",
    input: z.strictObject({}),
    run: async (_, ctx) => ({ sequences: (await call<Sequence[]>(ctx, getSequences)).map((s) => ({ ...s, enrollments: s.enrollments.slice(-50), people: s.enrollments.length })) }),
  }),
  tool({
    name: "save_email_sequence",
    title: "Create or change an email sequence",
    kind: "write",
    description: "Without an id it creates a sequence, switched off unless you say enabled: true. People join when they get the start tag from then on, through an automation step, or with sequence_member.",
    input: z.strictObject({
      id: z.string().optional(),
      name: z.string().trim().min(1).max(100).optional(),
      start_tag: z.string().max(40).optional().describe("People who get this tag join by themselves. Empty = only by hand or from an automation"),
      stop_on: z.strictObject({ reply: z.boolean().default(true), booked: z.boolean().default(true), won: z.boolean().default(true) }).optional().describe("Stop when they reply, book a call, or become a customer"),
      steps: z.array(Step).min(1).max(20).optional().describe("The complete list"),
      enabled: z.boolean().optional(),
    }),
    async run(i, ctx) {
      const was = i.id ? find(readDb().sequences, i.id, "sequence", "list_email_sequences") : undefined;
      if (!was && !i.steps) throw new ToolError("A new sequence needs steps.");
      i.steps?.forEach((s) => template(s.template_id));
      return call(ctx, postSequence, { body: { ...camel<object>(i), ...(was ? {} : { enabled: i.enabled ?? false }) } });
    },
  }),
  tool({
    name: "sequence_member",
    title: "Add or remove someone in a sequence",
    kind: "send",
    description: "add: the contact starts getting the sequence's emails. stop: they get no more of them.",
    input: z.strictObject({ sequence_id: z.string().min(1), contact_id: z.string().min(1), action: z.enum(["add", "stop"]) }),
    async run(i, ctx) {
      find(readDb().contacts, i.contact_id, "contact", "list_contacts");
      return call(ctx, sequenceAction, { params: { id: i.sequence_id }, body: { action: i.action, contactId: i.contact_id } });
    },
  }),
  tool({
    name: "delete_email_item",
    title: "Delete a template, campaign or sequence",
    kind: "delete",
    description: "Deletes one for good. Deleting a campaign also deletes its results, and deleting a sequence stops it for everyone in it.",
    input: z.strictObject({ kind: z.enum(["template", "campaign", "sequence"]), id: z.string().min(1) }),
    async run(i, ctx) {
      const db = readDb();
      const [items, route] = i.kind === "template" ? [db.templates, deleteTemplate] : i.kind === "campaign" ? [db.campaigns, deleteCampaign] : [db.sequences, deleteSequence];
      const x = find<{ id: string; name: string }>(items as { id: string; name: string }[], i.id, i.kind, `list_email_${i.kind}s`);
      const inUse = i.kind === "template" && (db.sequences.find((s) => s.steps.some((t) => t.templateId === x.id))?.name ?? db.campaigns.find((c) => c.templateId === x.id && c.status !== "sent")?.name);
      if (inUse) throw new ToolError(`"${inUse}" still uses this template. Give it another one first.`);
      await call(ctx, route, { method: "DELETE", query: { id: x.id } });
      return { deleted: x.name };
    },
  }),
];
