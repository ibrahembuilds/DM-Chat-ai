import fs from "node:fs";
import path from "node:path";
import { agentFromTemplate } from "./agents/templates";
import { defaultChannels } from "./channels/defaults";
import { defaultBooking, defaultGoogle } from "./booking/defaults";
import { defaultEmail, newSecret, welcomeTemplate } from "./email/defaults";
import { emptyContact } from "./contacts";
import { autoLayout, graphFromSteps } from "./flows";
import type { Agent, Automation, Contact, Conversation, Db, FlowEdge, Message, Step } from "./types";

// A single JSON file is plenty for one business on one machine.
// To go multi-user, replace readDb/writeDb with a real database; nothing else needs to change.
// Read on every call (not once at startup) so tests can point it at a temporary folder.
const dataDir = () => process.env.DMAICHAT_DATA_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), ".data");
const dbPath = () => path.join(dataDir(), "db.json");

export const now = () => new Date().toISOString();
export const uid = () => Math.random().toString(36).slice(2, 10);

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** First start: sample data to look around, or an empty start with DMAICHAT_NO_SAMPLES=1 (agents and automations stay). */
function seed(): Db {
  const db = sampleData();
  if (["1", "true"].includes(process.env.DMAICHAT_NO_SAMPLES ?? "")) {
    db.conversations = [];
    db.contacts = [];
  }
  return db;
}

function sampleData(): Db {
  const setter: Agent = {
    id: "setter",
    ...agentFromTemplate("setter", {
      name: "Sam",
      color: "violet",
      link: "https://cal.com/your-name/intro-call",
      knowledge: "Good fit: wants to lose fat or build strength, can train 3+ days a week, ready to invest in coaching.\nNot a fit: under 18, or looking for medical advice.",
    }),
  };
  const support: Agent = {
    id: "support",
    ...agentFromTemplate("support", { name: "Ava", color: "sky", link: "https://example.com/help" }),
  };
  const sales: Agent = {
    id: "sales",
    ...agentFromTemplate("sales", { name: "Leo", color: "amber", link: "https://example.com/shop" }),
  };

  const m = (author: Message["author"], text: string, minutesAgo: number, extra: Partial<Message> = {}): Message => ({
    id: uid(),
    author,
    text,
    at: ago(minutesAgo),
    ...extra,
  });

  const jess = emptyContact({ name: "Jess Moreno", handles: { instagram: "jess.lifts" }, tags: ["coaching-lead"], fields: { goal: "Stronger for a June hike" } });
  const daniel = emptyContact({ name: "Daniel R.", handles: { whatsapp: "Daniel R." }, phone: "+1 555 0142", tags: ["customer"] });
  const priya = emptyContact({ name: "Priya Shah", handles: { messenger: "Priya Shah" }, email: "priya@example.com", tags: ["customer", "program"] });
  const contacts: Contact[] = [jess, daniel, priya];

  return {
    version: 7,
    settings: {
      businessName: "Peak Form Coaching",
      businessInfo: [
        "Sample business. Replace this with your own details.",
        "We are an online fitness coaching business run by coach Maya.",
        "1:1 Coaching: custom training + nutrition plan, weekly check-ins, $199 per month.",
        "12-Week Program: self-guided training app with video lessons, $149 one-time.",
        "Free 15-minute intro call to see if coaching is a fit.",
        "Most clients train 3-4 days a week, at home or in the gym.",
        "Refunds: the 12-Week Program can be refunded within 14 days.",
        "Support hours: Monday to Friday, 9am to 5pm (EST).",
      ].join("\n"),
      autopilot: true,
      channelAgents: { instagram: "setter", messenger: "sales", whatsapp: "support", website: "support", email: "support" },
      widgetColor: "#0a0a0a",
      widgetGreeting: "Hi! Questions about coaching or the program? Ask away.",
      assistant: { providerId: null, model: "" },
      booking: defaultBooking("Peak Form Coaching"),
    },
    google: defaultGoogle(),
    bookings: [],
    email: defaultEmail(),
    templates: [welcomeTemplate("Peak Form Coaching")],
    emailLog: [],
    secret: newSecret(),
    campaigns: [],
    sequences: [],
    channels: defaultChannels(),
    inbound: [],
    providers: [],
    agents: [setter, support, sales],
    automations: [coachingFlow(), programFlow(), mentionFlow()],
    contacts,
    conversations: [
      {
        id: uid(),
        channel: "instagram",
        customer: "jess.lifts",
        status: "agent",
        agentId: "setter",
        contactId: jess.id,
        flow: null,
        stage: "qualified",
        notes: "Wants to get stronger for a hiking trip in June. Trains 3x/week at home. Open to coaching.",
        unread: 0,
        createdAt: ago(64),
        updatedAt: ago(51),
        messages: [
          m("customer", "COACH", 64, { context: "Commented on your post" }),
          m("automation", "Hey! Thanks for the comment 🙌 Sending you the details now.", 64),
          m("agent", "Hey Jess! What made you reach out today? 😊", 63, { agentId: "setter" }),
          m("customer", "I want to get stronger before a big hike in June", 58),
          m("agent", "Love that goal! How often are you training right now?", 57, { agentId: "setter" }),
          m("customer", "about 3 times a week at home but no real plan", 53),
          m(
            "agent",
            "That's a great base. A plan built around your hike could make a big difference. Want to hop on a free 15-min call with Maya to map it out? https://cal.com/your-name/intro-call",
            51,
            { agentId: "setter" },
          ),
        ],
      },
      {
        id: uid(),
        channel: "whatsapp",
        customer: "Daniel R.",
        status: "needs_you",
        agentId: "support",
        contactId: daniel.id,
        flow: null,
        stage: "won",
        notes: "Existing client. Asking about a refund for the 12-Week Program bought 20 days ago.",
        unread: 1,
        createdAt: ago(22),
        updatedAt: ago(19),
        messages: [
          m("customer", "Hi, can I get a refund on the 12 week program? Bought it 3 weeks ago", 22),
          m("agent", "Thanks for reaching out, Daniel. I'm passing this to a teammate so they can look at your purchase. They'll reply here shortly.", 21, {
            agentId: "support",
          }),
          m("system", "Ava handed this chat to you: refund request outside the 14-day window.", 21),
          m("customer", "ok thanks", 19),
        ],
      },
      {
        id: uid(),
        channel: "messenger",
        customer: "Priya Shah",
        status: "done",
        agentId: "sales",
        contactId: priya.id,
        flow: null,
        stage: "won",
        notes: "Bought the 12-Week Program for home workouts.",
        unread: 0,
        createdAt: ago(300),
        updatedAt: ago(280),
        messages: [
          m("customer", "Is the program ok if I only have dumbbells at home?", 300),
          m("agent", "Yes! The 12-Week Program works at home with dumbbells, and it's $149 one-time. Here it is: https://example.com/shop", 299, {
            agentId: "sales",
          }),
          m("customer", "Just bought it 🎉", 282),
          m("agent", "Amazing, welcome aboard Priya! Check your email for the app login. 💪", 281, { agentId: "sales" }),
        ],
      },
    ],
  };
}

const step = <T extends Omit<Step, "id">>(s: T) => ({ id: uid(), ...s }) as Step;
const edge = (from: string, handle: string, to: string): FlowEdge => ({ id: uid(), from, handle, to });

// ---------- Sample automations (they show off each kind of node) ----------

/** Comment "coach" → ask their goal with buttons → serious leads go to Sam, the curious get a free guide. */
function coachingFlow(): Automation {
  const hello = step({ type: "message", text: "Hey! Thanks for the comment 🙌", link: "" });
  const lose = { id: uid(), label: "Lose fat" };
  const strength = { id: uid(), label: "Build strength" };
  const curious = { id: uid(), label: "Just curious" };
  const goal = step({ type: "choice", question: "What's your main goal right now?", options: [lose, strength, curious], field: "goal" });
  const tagLead = step({ type: "tag", tag: "coaching-lead" });
  const sam = step({ type: "agent", agentId: "setter", replyNow: true });
  const guide = step({ type: "message", text: "No problem! Here's our free starter guide 💪", link: "https://example.com/free-guide" });
  const tagCurious = step({ type: "tag", tag: "curious" });
  const steps = [hello, goal, tagLead, sam, guide, tagCurious];
  const edges = [
    edge("trigger", "out", hello.id),
    edge(hello.id, "out", goal.id),
    edge(goal.id, lose.id, tagLead.id),
    edge(goal.id, strength.id, tagLead.id),
    edge(goal.id, "other", tagLead.id),
    edge(tagLead.id, "out", sam.id),
    edge(goal.id, curious.id, guide.id),
    edge(guide.id, "out", tagCurious.id),
  ];
  return { id: uid(), name: "Coaching leads from comments", enabled: true, trigger: "comment", keywords: ["coach", "info"], steps, edges, layout: autoLayout({ steps, edges }), fired: 18 };
}

/** Comment "program" → if we already have their email, skip asking. */
function programFlow(): Automation {
  const link = step({ type: "message", text: "Here's the 12-Week Program 💪", link: "https://example.com/shop" });
  const hasEmail = step({ type: "condition", check: "has_email", value: "" });
  const ask = step({ type: "ask", question: "Want the free 7-day starter plan too? What's your email?", field: "email" });
  const sent = step({ type: "message", text: "Sent! Check your inbox 📩", link: "" });
  const tag = step({ type: "tag", tag: "program-lead" });
  const leo = step({ type: "agent", agentId: "sales", replyNow: false });
  const steps = [link, hasEmail, ask, sent, tag, leo];
  const edges = [
    edge("trigger", "out", link.id),
    edge(link.id, "out", hasEmail.id),
    edge(hasEmail.id, "no", ask.id),
    edge(ask.id, "out", sent.id),
    edge(sent.id, "out", tag.id),
    edge(hasEmail.id, "yes", tag.id),
    edge(tag.id, "out", leo.id),
  ];
  return { id: uid(), name: "Program link + email capture", enabled: true, trigger: "comment", keywords: ["program", "link"], steps, edges, layout: autoLayout({ steps, edges }), fired: 9 };
}

function mentionFlow(): Automation {
  return {
    id: uid(),
    name: "Thank story mentions",
    enabled: true,
    trigger: "mention",
    keywords: [],
    ...graphFromSteps([step({ type: "message", text: "Thank you for the shoutout! 💛", link: "" }), step({ type: "tag", tag: "fan" })]),
    fired: 3,
  };
}

/** Upgrades data saved by v2 (one-reply automations, no contacts) without losing anything. */
function migrateV2(old: Record<string, unknown>): Db {
  type OldAutomation = Omit<Automation, "name" | "steps"> & { reply: string; link: string; then: "agent" | "you"; agentId: string | null };
  const db = old as unknown as Db;
  (db as unknown as { version: number }).version = 3;
  db.settings.assistant ??= { providerId: null, model: "" };
  db.automations = (old.automations as OldAutomation[]).map((a) => ({
    id: a.id,
    name: a.keywords.length ? `Reply to “${a.keywords[0]}”` : "Automation",
    enabled: a.enabled,
    trigger: a.trigger,
    keywords: a.keywords,
    fired: a.fired,
    ...graphFromSteps([
      step({ type: "message", text: a.reply, link: a.link }),
      a.then === "you" ? step({ type: "human" }) : step({ type: "agent", agentId: a.agentId, replyNow: a.trigger === "comment" }),
    ]),
  }));
  db.contacts = [];
  for (const c of db.conversations as Conversation[]) {
    let contact = db.contacts.find((x) => x.handles[c.channel] === c.customer);
    if (!contact) {
      contact = emptyContact({ name: c.customer, handles: { [c.channel]: c.customer }, createdAt: c.createdAt });
      db.contacts.push(contact);
    }
    c.contactId = contact.id;
    c.flow = null;
  }
  return db;
}

/** Upgrades v3 (automations were a straight list of steps) to v4 (a graph you can branch). */
function migrateV3(db: Db): Db {
  (db as unknown as { version: number }).version = 4;
  for (const a of db.automations) {
    if (!a.edges) Object.assign(a, graphFromSteps(a.steps));
  }
  // Chats paused on a v3 "ask" step resume with their agent instead.
  for (const c of db.conversations) c.flow = null;
  return db;
}

/** Upgrades v4 to v5: booking settings, the Google connection, and bookings. */
function migrateV4(db: Db): Db {
  (db as unknown as { version: number }).version = 5;
  db.settings.booking ??= defaultBooking(db.settings.businessName);
  db.google ??= defaultGoogle();
  db.bookings ??= [];
  return db;
}

/** Upgrades v5 to v6: email settings, templates, and a secret for signed links. */
function migrateV5(db: Db): Db {
  (db as unknown as { version: number }).version = 6;
  db.email ??= defaultEmail();
  db.templates ??= [welcomeTemplate(db.settings.businessName)];
  db.emailLog ??= [];
  db.secret ??= newSecret();
  db.campaigns ??= [];
  db.sequences ??= [];
  db.settings.channelAgents.email ??= db.agents.find((a) => a.role === "support")?.id ?? null;
  return db;
}

/** Upgrades v6 to v7: Instagram, Messenger and WhatsApp connections. */
function migrateV6(db: Db): Db {
  db.version = 7;
  db.channels ??= defaultChannels();
  db.inbound ??= [];
  return db;
}

/** One upgrade per version, applied in order: v2 → v3 → … → v7. */
const UPGRADES: Record<number, (db: Db) => Db> = {
  2: (db) => migrateV2(db as unknown as Record<string, unknown>),
  3: migrateV3,
  4: migrateV4,
  5: migrateV5,
  6: migrateV6,
};

function upgrade(old: Db): Db {
  let db = old;
  while (UPGRADES[db.version]) db = UPGRADES[db.version](db);
  return db;
}

// ---------- Fast storage ----------
// The data file is parsed once and kept in memory. It is re-read only when the file changes on disk
// (e.g. you edited it by hand). Every write bumps a revision number, which the API uses for ETags so
// polling clients get a tiny "304 Not Modified" when nothing changed.
//
// The cache lives on globalThis because Next.js may bundle this module more than once per server process.
type Cache = { db: Db; path: string; mtimeMs: number; rev: number };
type Lanes = { tails: Map<string, Promise<unknown>>; running: number };
const g = globalThis as unknown as { __dmaichat?: Cache; __dmaichatBoot?: string; __dmaichatRev?: number; __dmaichatLanes?: Lanes };
g.__dmaichatBoot ??= Date.now().toString(36);
const lanes: Lanes = (g.__dmaichatLanes ??= { tails: new Map(), running: 0 });

/** After a failed change the in-memory copy may be half-changed: reload it from disk, unless other chats are still using it. */
const dropCache = () => {
  if (lanes.running === 0) g.__dmaichat = undefined;
};

// Only ever goes up, even after the cache is dropped, so an old ETag never matches new data.
const nextRev = () => (g.__dmaichatRev = (g.__dmaichatRev ?? 0) + 1);

function remember(db: Db) {
  const p = dbPath();
  g.__dmaichat = { db, path: p, mtimeMs: fs.statSync(p).mtimeMs, rev: nextRev() };
}

export function readDb(): Db {
  const DB_PATH = dbPath();
  if (!fs.existsSync(DB_PATH)) {
    const db = seed();
    writeDb(db);
    return db;
  }
  const cached = g.__dmaichat;
  // While a chat is being answered, everyone keeps using the same copy, so nobody saves over anybody else.
  if (cached && cached.path === DB_PATH && (lanes.running > 0 || cached.mtimeMs === fs.statSync(DB_PATH).mtimeMs)) return cached.db;

  const db = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
  if (db.version === 7) {
    remember(db);
    return db as Db;
  }
  // Keep a copy of the old file before changing anything.
  fs.copyFileSync(DB_PATH, path.join(dataDir(), `db.v${db.version ?? 1}-backup-${Date.now()}.json`));
  // v1 data is too different, so start fresh.
  const upgraded = UPGRADES[db.version] ? upgrade(db) : seed();
  writeDb(upgraded);
  return upgraded;
}

export function writeDb(db: Db) {
  const DB_PATH = dbPath();
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db)); // compact: ~3x faster to write than pretty-printed
  fs.renameSync(tmp, DB_PATH);
  remember(db);
}

/** Copies the data file next to it (e.g. before "Start fresh") and returns the copy's path. */
export function backupDb(label: string) {
  readDb();
  const copy = path.join(dataDir(), `db.${label}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.copyFileSync(dbPath(), copy);
  return copy;
}

/** Changes every time data is saved. Used as the ETag for API responses. */
export function revision() {
  readDb();
  return `${g.__dmaichatBoot}-${g.__dmaichat?.rev ?? 0}`;
}

/** Read, change, and save in one step (for quick, synchronous changes). */
export function updateDb<T>(fn: (db: Db) => T): T {
  const db = readDb();
  let result: T;
  try {
    result = fn(db);
  } catch (err) {
    dropCache();
    throw err;
  }
  writeDb(db);
  return result;
}

/**
 * Read, change and save, for changes that wait on something slow (an AI model, Google, Meta).
 *
 * Work in the same `lane` runs one at a time, so two messages in one chat can't overwrite each other. Different
 * lanes run side by side, so one slow AI reply never keeps other customers waiting. Every lane works on the same
 * in-memory copy. Code that two chats must not run at once (booking a time) also takes a lock: see lib/lock.ts.
 */
export function transact<T>(fn: (db: Db) => Promise<T>, lane = "main"): Promise<T> {
  const run = (lanes.tails.get(lane) ?? Promise.resolve()).then(async () => {
    const db = readDb();
    lanes.running++;
    let failed = true;
    try {
      const result = await fn(db);
      writeDb(db);
      failed = false;
      return result;
    } finally {
      lanes.running--;
      if (failed) dropCache();
    }
  });
  const tail = run.catch(() => undefined);
  lanes.tails.set(lane, tail);
  void tail.then(() => {
    if (lanes.tails.get(lane) === tail) lanes.tails.delete(lane);
  });
  return run;
}
