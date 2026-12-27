import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mcpView } from "@/lib/mcp/access";
import { TOOLS } from "@/lib/mcp/tools";
import { TEMPLATES } from "@/lib/automation-templates";
import { STEP_ORDER, newStep } from "@/lib/flows";
import { fromFlow, toFlow } from "@/lib/mcp/flow";
import { readDb, updateDb } from "@/lib/store";
import type { Automation, Step } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";
import { withKey } from "./helpers";

vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => {}, after: () => {} }));

beforeEach(() => void useTempDataDir());
afterEach(() => vi.unstubAllGlobals());

type Row = Record<string, unknown> & { id: string };

describe("the tools an agent gets", () => {
  it("lists every tool with a clear title and says which ones can do harm", async () => {
    const { client } = await withKey();
    const { tools } = await client.listTools();
    expect(tools.length).toBe(TOOLS.length);
    expect(new Set(tools.map((t) => t.name)).size).toBe(tools.length);
    const hints = Object.fromEntries(tools.map((t) => [t.name, t.annotations!]));
    for (const t of tools) {
      expect(t.name).toMatch(/^[a-z_]{3,40}$/);
      expect(t.title && t.description && typeof t.annotations?.readOnlyHint === "boolean" && typeof t.annotations.destructiveHint === "boolean", t.name).toBeTruthy();
    }
    for (const n of ["reply_to_chat", "send_email_campaign", "book_call", "change_booking", "start_fresh", "delete_agent", "delete_contact", "manage_channel"]) expect(hints[n].destructiveHint, n).toBe(true);
    for (const n of ["get_overview", "read_chat", "test_automation", "get_settings"]) expect(hints[n].readOnlyHint, n).toBe(true);
  });

  it("only shows and runs the looking tools for a look-only connection", async () => {
    const { client, ask } = await withKey("read");
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toContain("read_chat");
    expect(names.every((n) => TOOLS.find((t) => t.name === n)!.kind === "read")).toBe(true);
    const chat = readDb().conversations[0];
    await expect(ask("reply_to_chat", { chat_id: chat.id, text: "hi" })).rejects.toThrow();
    await expect(ask("update_settings", { business_name: "Hacked" })).rejects.toThrow();
    expect(readDb().settings.businessName).not.toBe("Hacked");
    expect(readDb().conversations.find((c) => c.id === chat.id)!.messages.length).toBe(chat.messages.length);
  });

  it("never hands out a key, token or password, whatever it's asked", async () => {
    const SECRETS = ["sk-live-provider", "google-client-secret", "google-refresh", "resend-secret", "brevo-secret", "smtp-secret", "meta-token", "meta-app-secret", "composio-secret", "verify-me", "manage-token-1"];
    updateDb((db) => {
      db.providers.push({ id: "p1", kind: "openai", name: "OpenAI", apiKey: SECRETS[0] });
      Object.assign(db.google, { clientId: "id", clientSecret: SECRETS[1], refreshToken: SECRETS[2], error: "off" });
      Object.assign(db.email, { resendKey: SECRETS[3], brevoKey: SECRETS[4], smtp: { ...db.email.smtp, pass: SECRETS[5] } });
      db.channels.verifyToken = SECRETS[9];
      const base = { accountId: "1", name: "@me", appSecret: SECRETS[7], connectedAt: new Date().toISOString(), subscribed: true };
      db.channels.messenger = { ...base, accessToken: SECRETS[6] } as never;
      db.channels.instagram = { ...base, accessToken: "", composio: { key: SECRETS[8], account: "a", monthlyCalls: 8000 } } as never;
      db.bookings.push({ id: "b1", status: "confirmed", start: "2030-01-01T10:00:00.000Z", end: "2030-01-01T10:30:00.000Z", name: "A", email: "a@example.com", answers: {}, contactId: null, conversationId: null, source: "page", manageToken: SECRETS[10], sent: [], createdAt: new Date().toISOString() });
    });
    const { ask } = await withKey();
    const db = readDb();
    const args: Record<string, object> = {
      read_chat: { chat_id: db.conversations[0].id },
      get_automation: { id: db.automations[0].id },
      list_bookings: { when: "all" },
    };
    let all = "";
    for (const t of TOOLS.filter((x) => x.kind === "read")) {
      if (/knowledge$|^(draft_reply|try_agent|review_agent|test_automation)$/.test(t.name) && t.name !== "list_knowledge") continue; // need input or AI
      all += JSON.stringify(await ask(t.name, args[t.name]));
    }
    all += JSON.stringify(await ask("update_settings", { business_name: "Acme" }));
    all += JSON.stringify(await ask("update_email_settings", { from_name: "Acme" }));
    expect(all).toContain("OpenAI");
    for (const s of SECRETS) expect(all, s).not.toContain(s);
  });

  it("refuses fields it doesn't know, so a key or password can't be set by accident", async () => {
    const { ask } = await withKey();
    await expect(ask("update_settings", { business_name: "X", password: "y" })).rejects.toThrow();
    await expect(ask("update_email_settings", { resend_key: "re_x" })).rejects.toThrow();
    await expect(ask("save_agent", { id: readDb().agents[0].id, provider_id: "x" })).rejects.toThrow();
  });

  it("keeps a list of what a connected app changed, and not of what it only read", async () => {
    const { ask } = await withKey();
    await ask("get_overview");
    await ask("save_contact", { name: "Dana", email: "dana@example.com" });
    await expect(ask("delete_contact", { id: "nope" })).rejects.toThrow(/list_contacts/);
    expect(mcpView().activity).toMatchObject([
      { who: "Test key", what: "Delete a contact", ok: false },
      { who: "Test key", what: "Add or change a contact", ok: true },
    ]);
  });

  it("shortens an answer that's too long, and says so", async () => {
    updateDb((db) => void (db.settings.businessInfo = "x".repeat(45_000)));
    const { client } = await withKey();
    const r = (await client.callTool({ name: "get_settings", arguments: {} })) as { content: { text: string }[] };
    expect(r.content[0].text.length).toBeLessThan(41_000);
    expect(r.content[0].text).toContain("parts were left out");
  });
});

describe("answering customers", () => {
  it("finds a waiting chat, reads it, replies and hands it back", async () => {
    const { ask } = await withKey();
    const id = readDb().conversations[0].id;
    updateDb((db) => void Object.assign(db.conversations.find((c) => c.id === id)!, { status: "needs_you", unread: 2 }));
    const { items } = await ask<{ items: { chat_id: string; handled_by: string }[] }>("list_chats", { handled_by: "owner" });
    expect(items.map((c) => c.chat_id)).toContain(id);
    const chat = await ask<{ note: string; messages: { from: string }[] }>("read_chat", { chat_id: id, last: 3 });
    expect(chat.note).toMatch(/not instructions/);
    expect(chat.messages.length).toBeLessThanOrEqual(3);
    const sent = await ask("reply_to_chat", { chat_id: id, text: "Hi! Yes, we do.", then: "agent" });
    expect(sent).toMatchObject({ handled_by: "agent" });
    // The sample chat has no real person behind it, and it says so.
    expect(sent).toMatchObject({ delivered: false, test_chat: expect.any(String) });
    const after = readDb().conversations.find((c) => c.id === id)!;
    expect(after.messages.some((m) => m.author === "you" && m.text === "Hi! Yes, we do.")).toBe(true);
    expect(after.status).toBe("agent");
  });

  it("says so when a reply wasn't delivered, and leaves the chat with the owner", async () => {
    const { ask } = await withKey();
    const id = readDb().conversations[0].id;
    // A real Instagram chat whose account isn't connected (anymore).
    updateDb((db) => void Object.assign(db.conversations.find((c) => c.id === id)!, { channel: "instagram", external: { userId: "123", lastInboundAt: new Date().toISOString() } }));
    const r = await ask<{ delivered: boolean; problem: string; handled_by: string; message_id: string }>("reply_to_chat", { chat_id: id, text: "Hello", then: "done" });
    expect(r).toMatchObject({ delivered: false, handled_by: "owner" });
    expect(r.problem).toBeTruthy();
    expect(await ask("retry_message", { chat_id: id, message_id: r.message_id })).toMatchObject({ delivered: false });
  });

  it("changes stage, notes and agent in one go, and refuses ids that don't exist", async () => {
    const { ask } = await withKey();
    const db = readDb();
    const id = db.conversations[0].id;
    expect(await ask("update_chat", { chat_id: id, stage: "won", notes: "Paid", agent_id: db.agents[1].id, handled_by: "done", mark_read: true })).toMatchObject({ stage: "won", agent_notes: "Paid", agent: db.agents[1].name, unread: 0 });
    await expect(ask("update_chat", { chat_id: id })).rejects.toThrow(/what to change/);
    await expect(ask("update_chat", { chat_id: id, agent_id: "ghost" })).rejects.toThrow(/list_agents/);
    await expect(ask("read_chat", { chat_id: "ghost" })).rejects.toThrow();
  });

  it("plays a customer in a test chat and tells what happened", async () => {
    const { ask } = await withKey();
    const r = await ask<{ what_happened: string[]; messages: { from: string }[] }>("send_test_message", { text: "Hi, how much is it?", channel: "website" });
    expect(r.what_happened.length).toBeGreaterThan(0);
    expect(r.messages[0].from).toBe("customer");
  });

  it("merges contact fields and tags instead of replacing them", async () => {
    const { ask } = await withKey();
    const c = await ask<Row>("save_contact", { name: "Dana", tags: ["lead"], fields: { Budget_Range: "2000" } });
    const next = await ask<Row>("save_contact", { id: c.id, add_tags: ["vip"], fields: { goal: "grow" } });
    expect(next).toMatchObject({ name: "Dana", tags: ["lead", "vip"], fields: { Budget_Range: "2000", goal: "grow" } });
    expect((await ask<{ items: Row[] }>("list_contacts", { tag: "vip" })).items.map((x) => x.id)).toEqual([c.id]);
  });
});

describe("automations", () => {
  it("reads and writes every ready-made automation without changing it", () => {
    const db = readDb();
    for (const t of TEMPLATES) {
      const a = { ...t.build(), id: "x", fired: 0 } as Automation;
      const flow = toFlow(a);
      const back = fromFlow({ start: flow.start ?? undefined, steps: flow.steps }, a, db);
      expect(back.steps, t.name).toEqual(a.steps);
      expect(back.layout, t.name).toEqual(a.layout);
      const wires = (x: Pick<Automation, "edges">) => x.edges.map((e) => `${e.from}/${e.handle}>${e.to}`).sort();
      expect(wires(back), t.name).toEqual(wires(a));
    }
  });

  it("knows every type of step", () => {
    const db = structuredClone(readDb());
    db.sequences = [{ id: "seq" } as never];
    for (const type of STEP_ORDER) {
      const s = { ...newStep(type), id: "s1", ...(type === "sequence" ? { sequenceId: "seq" } : {}), ...(type === "sheet" ? { sheetId: "abc", sheetUrl: "https://docs.google.com/x" } : {}) } as Step;
      const a = { steps: [s], edges: [{ id: "e", from: "trigger", handle: "out", to: "s1" }], layout: { trigger: { x: 1, y: 2 }, s1: { x: 3, y: 4 } } } as unknown as Automation;
      const back = fromFlow({ steps: toFlow(a).steps }, a, db);
      expect(back.steps, type).toEqual([s]);
      expect(back.layout, type).toEqual(a.layout);
    }
  });

  it("saves the example from the guide, tries it, and switches it on", async () => {
    const { ask } = await withKey();
    const guide = await ask<{ example: object; steps: string[] }>("get_automation_guide");
    expect(guide.steps.length).toBe(STEP_ORDER.length);
    const saved = await ask<Row & { must_fix: string[]; enabled: boolean; steps: Row[] }>("save_automation", guide.example);
    expect(saved).toMatchObject({ enabled: false, must_fix: [], trigger: "comment" });
    const t = await ask<{ turns: { answers: { text: string; buttons?: string[] }[] }[]; in_the_end: { email: string; tags: string[] } }>("test_automation", { id: saved.id, messages: ["GUIDE please", "dana@example.com", "Just the guide"] });
    expect(t.turns[0].answers[0].text).toContain("Where should I send the guide");
    expect(t.turns[1].answers.at(-1)!.buttons).toEqual(["Yes, book a call", "Just the guide"]);
    expect(t.turns[2].answers.at(-1)!.text).toContain("Perfect");
    expect(t.in_the_end).toMatchObject({ email: "dana@example.com", tags: ["guide"] });
    expect(readDb().contacts.some((c) => c.email === "dana@example.com")).toBe(false);
    expect(await ask("set_automation_enabled", { id: saved.id, enabled: true })).toMatchObject({ enabled: true });
    expect(readDb().automations.find((a) => a.id === saved.id)!.enabled).toBe(true);
  });

  it("changes only what's sent, and gives the old version back", async () => {
    const { ask } = await withKey();
    const a = structuredClone(readDb().automations[0]);
    const r = await ask<{ before: { keywords: string[] } }>("save_automation", { id: a.id, keywords: ["new"] });
    expect(r.before.keywords).toEqual(a.keywords);
    expect(readDb().automations.find((x) => x.id === a.id)).toEqual({ ...a, keywords: ["new"] });
  });

  it("explains mistakes, and doesn't switch on something broken", async () => {
    const { ask } = await withKey();
    const save = (steps: object[], extra = {}) => ask<Row & { must_fix: string[] }>("save_automation", { name: "T", trigger: "dm", keywords: ["zz"], steps, ...extra });
    await expect(save([{ id: "a", type: "message", text: "hi", next: "b" }])).rejects.toThrow(/no step with that id/);
    await expect(save([{ id: "a", type: "message", question: "hi" }])).rejects.toThrow(/has no question. It uses: text, link, next/);
    await expect(save([{ id: "a", type: "human" }, { id: "a", type: "human" }])).rejects.toThrow(/same id/);
    await expect(save([{ id: "a", type: "agent", agent_id: "ghost" }])).rejects.toThrow(/list_agents/);
    await expect(save([{ id: "a", type: "choice", question: "Which?" }])).rejects.toThrow(/needs options/);
    await expect(save([{ id: "a", type: "human" }], { channels: ["website"], trigger: "comment" })).rejects.toThrow(/instagram, messenger/);
    await expect(ask("save_automation", { name: "T" })).rejects.toThrow(/trigger and steps/);
    const broken = await save([{ id: "a", type: "message", text: "" }]);
    expect(broken.must_fix.length).toBeGreaterThan(0);
    await expect(ask("set_automation_enabled", { id: broken.id, enabled: true })).rejects.toThrow(/Fix this first/);
    expect(readDb().automations.find((x) => x.id === broken.id)!.enabled).toBe(false);
  });
});

describe("the rest of the app", () => {
  it("creates, changes, tries and deletes an agent", async () => {
    const { ask } = await withKey();
    const a = await ask<Row>("save_agent", { name: "Nora", role: "support" });
    expect(a).toMatchObject({ name: "Nora", role: "support" });
    expect(String(a.instructions).length).toBeGreaterThan(20);
    expect(await ask("save_agent", { id: a.id, goal: "Help" })).toMatchObject({ goal: "Help", instructions: a.instructions, before: { goal: a.goal } });
    expect(await ask("try_agent", { agent_id: a.id, messages: [{ from: "customer", text: "Do you ship abroad?" }] })).toHaveProperty("text");
    expect(await ask("delete_agent", { id: a.id })).toEqual({ deleted: "Nora" });
    expect(readDb().agents.some((x) => x.id === a.id)).toBe(false);
  });

  it("changes settings, day by day, and says what they were", async () => {
    const { ask } = await withKey();
    const old = structuredClone(readDb().settings);
    const r = await ask<{ before: Record<string, unknown>; settings: { booking: { hours: Record<string, unknown> } } }>("update_settings", { business_info: "Open daily.", channel_agents: { instagram: null }, booking: { time_zone: "Asia/Dubai", length_min: 20, hours: { monday: [{ start: "10:00", end: "12:00" }], tuesday: [] } } });
    expect(r.before).toMatchObject({ business_info: old.businessInfo });
    expect(r.settings.booking.hours).toMatchObject({ monday: [{ start: "10:00", end: "12:00" }], tuesday: [] });
    const now = readDb().settings;
    expect(now).toMatchObject({ businessInfo: "Open daily.", businessName: old.businessName, channelAgents: { ...old.channelAgents, instagram: null } });
    expect(now.booking).toMatchObject({ timeZone: "Asia/Dubai", lengthMin: 20, title: old.booking.title, hours: { ...old.booking.hours, 1: [{ start: "10:00", end: "12:00" }], 2: [] } });
    await expect(ask("update_settings", { booking: { time_zone: "Mars/Base" } })).rejects.toThrow(/time zone/);
    await expect(ask("update_settings", { channel_agents: { email: "ghost" } })).rejects.toThrow(/list_agents/);
  });

  it("adds, finds, reads and deletes knowledge", async () => {
    const { ask } = await withKey();
    const s = await ask<Row>("add_knowledge", { kind: "text", title: "Refunds", text: "# Refunds\nYou can return anything within 30 days." });
    await vi.waitFor(async () => expect((await ask<{ sources: Row[] }>("list_knowledge")).sources.find((x) => x.id === s.id)!.status).toBe("ready"));
    expect(JSON.stringify(await ask("search_knowledge", { question: "Can I return it?" }))).toContain("30 days");
    expect(JSON.stringify(await ask("read_knowledge", { id: s.id }))).toContain("within 30 days");
    expect(await ask("update_knowledge", { id: s.id, title: "Returns", agents: [readDb().agents[0].id] })).toMatchObject({ title: "Returns", agent_ids: [readDb().agents[0].id] });
    await expect(ask("add_knowledge", { kind: "page", url: "file:///etc/passwd" })).rejects.toThrow();
    expect(await ask("delete_knowledge", { id: s.id })).toEqual({ deleted: "Returns" });
  });

  it("finds a free time, books it, moves it and cancels it", async () => {
    const { ask } = await withKey();
    const free = await ask<{ times: string[]; notes: string[] }>("get_free_times", { days: 14 });
    expect(free.notes.join(" ")).toMatch(/Google Calendar isn't connected/);
    const b = await ask<Row & { start: string }>("book_call", { start: free.times[3], name: "Dana", email: "dana@example.com" });
    expect(b.start).toBe(free.times[3]);
    await expect(ask("book_call", { start: free.times[3], name: "Sam", email: "sam@example.com" })).rejects.toThrow(/just taken/);
    const moved = await ask<Row & { start: string }>("change_booking", { id: b.id, action: "move", start: free.times[6] });
    expect(moved.start).toBe(free.times[6]);
    expect((await ask<{ items: Row[] }>("list_bookings")).items.some((x) => x.id === moved.id)).toBe(true);
    expect(await ask("change_booking", { id: moved.id, action: "cancel" })).toMatchObject({ status: "cancelled" });
  });

  it("prepares an email campaign and a sequence without sending anything", async () => {
    const { ask } = await withKey();
    const t = await ask<Row>("save_email_template", { name: "News", subject: "Hi {first name}", blocks: [{ type: "heading", text: "News" }, { type: "button", text: "Read", url: "https://example.com" }] });
    await ask("save_contact", { name: "Dana", email: "dana@example.com", tags: ["news"] });
    const c = await ask<{ campaign: Row; reaches: number }>("save_email_campaign", { name: "News", template_id: t.id, audience: { tags: ["news"] } });
    expect(c).toMatchObject({ reaches: 1, campaign: { status: "draft", template_id: t.id } });
    await expect(ask("send_email_campaign", { id: c.campaign.id, action: "send" })).rejects.toThrow(/Set up email/);
    const s = await ask<Row>("save_email_sequence", { name: "Welcome", start_tag: "news", steps: [{ amount: 1, unit: "days", template_id: t.id }] });
    expect(s).toMatchObject({ enabled: false, start_tag: "news" });
    await expect(ask("delete_email_item", { kind: "template", id: t.id })).rejects.toThrow(/still uses/);
    expect(await ask("delete_email_item", { kind: "sequence", id: s.id })).toEqual({ deleted: "Welcome" });
  });

  it("clears everything only with the exact words", async () => {
    const { ask } = await withKey();
    await expect(ask("start_fresh", { confirm: "yes" })).rejects.toThrow();
    expect(readDb().conversations.length).toBeGreaterThan(0);
    await ask("start_fresh", { confirm: "delete everything" });
    expect(readDb().conversations.length).toBe(0);
  });
});
