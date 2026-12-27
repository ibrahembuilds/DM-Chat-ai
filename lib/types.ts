// All shared data shapes live here. Start reading the codebase from this file.

export type Channel = "instagram" | "messenger" | "whatsapp" | "website" | "email";
/** Channels that run through Meta: one webhook, one way of sending (lib/channels). */
export type MetaChannel = "instagram" | "messenger" | "whatsapp";
export type Trigger = "comment" | "dm" | "story_reply" | "mention";
export type Status = "agent" | "needs_you" | "done";
export type Stage = "new" | "qualified" | "booked" | "won" | "lost";
export type Author = "customer" | "agent" | "automation" | "you" | "system";
export type Tone = "friendly" | "professional" | "playful";

// ---------- AI providers (bring your own key) ----------

/** "webhook" = an agent you built yourself (n8n, Make, your own code) that answers over a URL. See lib/ai/external.ts. */
export type ProviderKind = "chatgpt" | "openai" | "anthropic" | "openrouter" | "deepseek" | "compatible" | "webhook";

export interface Provider {
  id: string;
  kind: ProviderKind;
  name: string;
  /** Stored on your own machine in .data/db.json. Never sent back to the browser. "chatgpt" has none: see lib/ai/chatgpt.ts. */
  apiKey: string;
  /** "compatible": the server's base URL (Ollama, Groq, LM Studio…). "webhook": your agent's URL. */
  baseURL?: string;
}

/** What the browser sees: the key is replaced by a hint. */
export type PublicProvider = Omit<Provider, "apiKey"> & {
  keyHint: string;
  hasKey: boolean;
  /** "chatgpt" only: who is signed in, and whether the plan can be used right now. */
  plan?: { email: string; state: "ready" | "limit" | "signed-out" };
};

// ---------- Agents ----------

export type AgentRole = "setter" | "support" | "sales" | "custom";
export type AgentColor = "violet" | "sky" | "amber" | "rose" | "emerald" | "slate";

export interface Agent {
  id: string;
  name: string;
  role: AgentRole;
  color: AgentColor;
  enabled: boolean;
  /** null = demo mode (no API key needed). */
  providerId: string | null;
  model: string;
  /** One sentence: what a win looks like for this agent. */
  goal: string;
  /** How the agent talks and the steps it follows. */
  instructions: string;
  /** Facts only this agent needs (on top of the shared business info). */
  knowledge: string;
  /** Booking link for setters, checkout link for sales, help page for support. */
  link: string;
  tone: Tone;
}

// ---------- Contacts ----------

export interface Contact {
  id: string;
  name: string;
  /** The person's handle on each channel, e.g. { instagram: "jess.lifts" }. */
  handles: Partial<Record<Channel, string>>;
  /** Their id on Instagram, Messenger or WhatsApp. Unlike a handle or a name, it never changes. */
  externalIds?: Partial<Record<MetaChannel, string>>;
  email: string;
  phone: string;
  tags: string[];
  notes: string;
  /** Anything else you collect, e.g. { budget: "$2k", goal: "lose 10kg" }. */
  fields: Record<string, string>;
  /** Bulk email (campaigns, sequences) only goes to "subscribed" (or not set) contacts. */
  emailStatus?: "subscribed" | "unsubscribed" | "bounced";
  /** When each tag was added, so sequences can start from "tag added". */
  tagsAddedAt?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

/** Built-in contact fields an automation can ask for. Any other name becomes a custom field. */
export const CONTACT_FIELDS = [
  { id: "email", label: "Email" },
  { id: "phone", label: "Phone" },
  { id: "name", label: "Name" },
] as const;

// ---------- Conversations ----------

export interface Message {
  id: string;
  author: Author;
  text: string;
  at: string;
  /** Which agent wrote it, when author is "agent". */
  agentId?: string;
  /** Shown above a customer message, e.g. "Commented on your post". */
  context?: string;
  /** Quick-reply buttons sent with a Choice question. */
  options?: string[];
  /** Knowledge library sources an agent reply was based on. */
  sources?: { title: string; url?: string }[];
  /** Email chats: Gmail's id once this reply was emailed, or why it couldn't be. */
  emailId?: string;
  emailError?: string;
  /** Instagram, Messenger, WhatsApp: the platform's id once the message was sent or received, or why it couldn't be sent. */
  externalId?: string;
  deliveryError?: string;
  /** WhatsApp reports how far a message got. */
  receipt?: "delivered" | "read";
  /** Photos, voice messages and files the customer sent. The link is Meta's own and stops working after a while. */
  attachments?: Attachment[];
  /** A call booked in this chat, shown as a card. */
  booking?: { id: string; start: string; end: string; meetUrl?: string; status: Booking["status"] };
}

/** "My own agent" has no model to pick: the agent behind the URL decides everything itself. */
export const OWN_AGENT_MODEL = "own-agent";

export interface Attachment {
  kind: "photo" | "video" | "audio" | "file" | "sticker" | "location" | "post" | "story";
  url?: string;
}

/** Who a chat reaches on Instagram, Messenger or WhatsApp. Chats without this (tests, website) are never sent to Meta. */
export interface ExternalChat {
  userId: string;
  /** WhatsApp: missing when the customer hides their number behind a username. */
  phone?: string;
  /** When they last sent a direct message. Meta lets a business reply for 24 hours after it. */
  lastDmAt?: string;
  /** A comment we haven't answered yet. Meta allows one private message per comment, within 7 days. */
  commentId?: string;
  commentAt?: string;
  /** The last few messages we sent, to tell them apart from ones you write in the Instagram or Messenger app. */
  sent?: { id: string; text: string }[];
}

export interface Conversation {
  id: string;
  channel: Channel;
  customer: string;
  visitorId?: string;
  status: Status;
  agentId: string | null;
  contactId: string | null;
  /** Set while an automation is waiting for the customer to answer an "ask" step. */
  flow: FlowState | null;
  stage: Stage;
  /** Running summary the agent keeps about this lead. */
  notes: string;
  unread: number;
  createdAt: string;
  updatedAt: string;
  messages: Message[];
  /** Email chats: the Gmail thread replies go into. */
  email?: { threadId: string; subject: string; lastMessageId: string; references: string };
  /** Real Instagram, Messenger and WhatsApp chats. */
  external?: ExternalChat;
}

// ---------- Automations (flows) ----------

export type ConditionCheck = "has_email" | "has_phone" | "has_tag" | "message_contains" | "channel_is" | "stage_is";

/** One node on the automation canvas. Nodes are joined by edges; see `FlowEdge`. */
export type Step =
  | { id: string; type: "message"; text: string; link: string }
  /** Sends a question, waits for the answer, and saves it on the contact. */
  | { id: string; type: "ask"; question: string; field: string }
  /** Sends a question with options. Each option has its own path ("handle" = option id), plus "other". */
  | { id: string; type: "choice"; question: string; options: { id: string; label: string }[]; field: string }
  /** Checks something and follows the "yes" or "no" path. */
  | { id: string; type: "condition"; check: ConditionCheck; value: string }
  | { id: string; type: "tag"; tag: string }
  | { id: string; type: "stage"; stage: Stage }
  /** Pauses, then continues. With cancelOnReply it's a follow-up: it only continues if the customer stays quiet. */
  | { id: string; type: "wait"; amount: number; unit: "minutes" | "hours" | "days"; cancelOnReply: boolean }
  /** Sends the contact + chat to another app (Google Sheets, Zapier, Make, a CRM…) as JSON. */
  | { id: string; type: "webhook"; url: string }
  /** Hands the chat to an agent (null = the channel's default). Ends the automation. */
  | { id: string; type: "agent"; agentId: string | null; replyNow: boolean }
  /** Sends the chat to a human. Ends the automation. */
  | { id: string; type: "human" }
  /** Emails the contact (or you) from your connected Gmail. Subject and body can use {name}, {email}, {goal}… */
  | { id: string; type: "gmail"; to: "contact" | "me"; subject: string; body: string; templateId?: string }
  /** Offers free times from your Google Calendar as buttons and books the one they tap. Paths: "booked", "other". */
  | { id: string; type: "book"; question: string }
  /** Adds the contact as a row in a Google Sheet the app created. */
  | { id: string; type: "sheet"; title: string; sheetId: string; sheetUrl: string }
  /** Puts an event on your own Google Calendar, e.g. "Call {name} back", after a delay. */
  | { id: string; type: "event"; title: string; amount: number; unit: "minutes" | "hours" | "days"; lengthMin: number }
  /** Adds the contact to an email sequence. */
  | { id: string; type: "sequence"; sequenceId: string };

export type StepType = Step["type"];

/** A connection on the canvas. `from` is a node id or "trigger"; `handle` names which output it leaves from. */
export interface FlowEdge {
  id: string;
  from: string;
  handle: string;
  to: string;
}

export interface Automation {
  id: string;
  name: string;
  enabled: boolean;
  trigger: Trigger;
  /** Which chats it listens on. Empty or missing = every chat the trigger can come from. */
  channels?: Channel[];
  /** Empty means "any message". */
  keywords: string[];
  steps: Step[];
  edges: FlowEdge[];
  /** Where each node sits on the canvas, including "trigger". */
  layout: Record<string, { x: number; y: number }>;
  fired: number;
}

export interface FlowState {
  automationId: string;
  /** The Ask, Choice or Wait node the automation is paused on. */
  nodeId: string;
  /** Contact field the answer is saved to ("" = don't save). */
  waitingFor: string;
  /** Wait nodes: when to continue (ISO time). Picked up by lib/scheduler.ts. */
  resumeAt?: string;
  /** Booking nodes: the time they tapped, while we wait for their email. */
  pick?: string;
  /** Wait nodes: the steps that already ran since the customer last wrote, so a loop can't message them forever. */
  passed?: string[];
}

// ---------- Settings + database ----------

export interface Settings {
  businessName: string;
  /** Facts every agent can use: prices, hours, policies, links. */
  businessInfo: string;
  /** Master switch: when off, agents only write drafts. */
  autopilot: boolean;
  channelAgents: Record<Channel, string | null>;
  widgetColor: string;
  widgetGreeting: string;
  /** Model used by the "Build with AI" automation builder. */
  assistant: { providerId: string | null; model: string };
  booking: BookingSettings;
  /** The "Get started" checklist: whether you've tried a test message, and whether you hid the guide. */
  setup?: { tested?: boolean; dismissed?: boolean };
}

// ---------- Booking ----------

/** Opening hours for one weekday, e.g. [{ start: "09:00", end: "17:00" }]. Empty = closed. */
export type DayHours = { start: string; end: string }[];
/** 0 = Sunday … 6 = Saturday, like Date.getDay(). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface BookingSettings {
  enabled: boolean;
  /** The booking page lives at /book/<slug>. */
  slug: string;
  /** Name of the call, e.g. "Free 30-min call". */
  title: string;
  /** IANA time zone your hours are in, e.g. "Asia/Dubai". */
  timeZone: string;
  lengthMin: number;
  /** Free minutes kept before and after every call. */
  gapMin: number;
  /** Nobody can book sooner than this. */
  noticeHours: number;
  /** Nobody can book further ahead than this. */
  daysAhead: number;
  hours: Record<Weekday, DayHours>;
  /** Extra questions on the booking page. */
  questions: { id: string; label: string; required: boolean }[];
  reminders: boolean;
  /** Email the owner about new and cancelled bookings. */
  notifyMe: boolean;
  /** Public address of this app, e.g. "https://chat.mysite.com", for links in emails. Filled in from your first visit. */
  siteUrl: string;
}

/** The owner's Google account. Stays on the server: never send it to the browser. */
export interface GoogleConnection {
  clientId: string;
  clientSecret: string;
  refreshToken: string | null;
  /** The connected Google account's email. */
  email: string | null;
  calendarId: string;
  /** Where reading the Gmail inbox left off (Gmail history id). */
  historyId?: string;
  /** Permissions the owner granted, e.g. Sheets ("drive.file") needs a reconnect for older connections. */
  scopes?: string[];
  /** Set when Google stops accepting our token, e.g. "Google access was removed. Reconnect Google in Settings." */
  error?: string;
}

export type BookingEmail = "confirm" | "remind24" | "remind1" | "owner" | "cancelled" | "owner-cancelled";

export interface Booking {
  id: string;
  status: "confirmed" | "cancelled";
  /** ISO, UTC. */
  start: string;
  end: string;
  name: string;
  email: string;
  answers: Record<string, string>;
  contactId: string | null;
  conversationId: string | null;
  source: "chat" | "page";
  googleEventId?: string;
  meetUrl?: string;
  /** Secret part of the customer's /book/manage/<token> link. */
  manageToken: string;
  /** The customer's time zone (from the booking page), for times in their emails. */
  timeZone?: string;
  /** Emails already sent, so none goes out twice. */
  sent: BookingEmail[];
  /** Failed sending attempts per email; we stop after a few. */
  tries?: Partial<Record<BookingEmail, number>>;
  /** Demo mode: emails we would have sent, shown in the app instead. */
  previews?: { kind: BookingEmail; to: string; subject: string; text: string; at: string }[];
  /** Booked from the Channels test console. */
  test?: boolean;
  createdAt: string;
  cancelledAt?: string;
  /** When the customer picked a new time: the booking that replaced this one. */
  movedTo?: string;
}

// ---------- Instagram, Messenger, WhatsApp ----------

/** One connected account. The token and secret stay on the server: the browser gets publicChannels() only. */
export interface MetaConnection {
  accessToken: string;
  /** Proves that incoming webhooks really come from Meta. */
  appSecret: string;
  /** Instagram apps have a second secret ("Instagram app secret"). Kept too, so either one can prove a message is from Meta. */
  instagramSecret?: string;
  /** Instagram account id, Facebook Page id, or WhatsApp phone number id. */
  accountId: string;
  /** WhatsApp Business Account id. */
  businessId?: string;
  /** "@handle", Page name or phone number, as Meta reports it. */
  name: string;
  connectedAt: string;
  /** Has Meta agreed to send us this account's messages? If not, why. */
  subscribed: boolean;
  subscribeError?: string;
  /** Instagram tokens last 60 days: when to renew this one, and when it stops working. */
  refreshAt?: string;
  expiresAt?: string;
  lastEventAt?: string;
  /** Set when Meta refuses our token or messages arrive for another account. */
  error?: string;
  /** Set when the account is reached through Composio instead of the owner's own Meta app. There's no token or app secret then. */
  composio?: ComposioLink;
}

/** An Instagram account that's already connected in the owner's Composio account (lib/channels/composio.ts). */
export interface ComposioLink {
  /** Their Composio consumer key. Stays on the server. */
  key: string;
  /** Which connected account to use: Composio's own id for it. */
  account: string;
  /** Composio can't send us new messages, so we look for them, and every look counts toward the owner's Composio plan. */
  monthlyCalls: number;
  /** Calls made on `day` (UTC, like "2026-12-27"). */
  day: string;
  calls: number;
  /** When we last looked, and when a look last worked: anything newer than that may be new to us. */
  checkedAt?: string;
  okAt: string;
  /** When a message last came in or went out. Busy chats are checked more often. */
  activeAt: string;
  /** Message ids we already took in, newest last. */
  seen: string[];
  /** Checks that failed in a row. */
  fails: number;
}

export interface ChannelsConfig {
  /** You paste this into the Meta app, so Meta can check the webhook address is yours. */
  verifyToken: string;
  /** When Meta last checked the webhook address. */
  verifiedAt?: string;
  instagram: MetaConnection | null;
  messenger: MetaConnection | null;
  whatsapp: MetaConnection | null;
}

/** Something that happened on Meta, saved before it's handled so a restart never loses a customer's message. */
export interface InboundEvent {
  /** Meta's message or comment id. Meta can send the same one twice. */
  id: string;
  channel: MetaChannel;
  /** The business account it was sent to. */
  accountId: string;
  /** "echo" = you answered from the Instagram or Messenger app itself. */
  kind: "message" | "echo";
  trigger: Trigger;
  userId: string;
  phone?: string;
  username?: string;
  name?: string;
  text: string;
  attachments?: Attachment[];
  commentId?: string;
  at: string;
  tries?: number;
}

// ---------- Email ----------

export type EmailProvider = "gmail" | "resend" | "brevo" | "smtp";

/** How email is sent. Keys and passwords stay on the server. */
export interface EmailConfig {
  provider: EmailProvider;
  fromName: string;
  /** Sender address for Resend, Brevo and SMTP (Gmail always sends as the connected account). */
  fromEmail: string;
  replyTo: string;
  /** Your postal address, shown at the bottom of bulk emails (required by anti-spam laws). */
  address: string;
  /** Count opens and clicks in campaigns and sequences. */
  tracking: boolean;
  /** Most bulk emails a day (Gmail allows about 500). */
  dailyLimit: number;
  resendKey: string;
  brevoKey: string;
  smtp: { host: string; port: number; secure: boolean; user: string; pass: string };
}

export type EmailBlock =
  | { id: string; type: "heading"; text: string }
  | { id: string; type: "text"; text: string }
  | { id: string; type: "button"; text: string; url: string }
  | { id: string; type: "image"; url: string; alt: string }
  | { id: string; type: "divider" };

export interface EmailTemplate {
  id: string;
  name: string;
  subject: string;
  /** Short line shown next to the subject in most inboxes. */
  preview: string;
  blocks: EmailBlock[];
  updatedAt: string;
}

/** Who gets a campaign. Empty lists = no filter. "any": matches any filled-in filter; "all": every one. */
export interface Audience {
  tags: string[];
  stages: Stage[];
  channels: Channel[];
  match: "any" | "all";
}

export interface CampaignRecipient {
  contactId: string;
  email: string;
  status: "queued" | "sent" | "failed" | "skipped";
  sentAt?: string;
  openedAt?: string;
  clickedAt?: string;
  error?: string;
}

export interface Campaign {
  id: string;
  name: string;
  templateId: string;
  audience: Audience;
  status: "draft" | "scheduled" | "sending" | "sent" | "paused";
  scheduledAt?: string;
  createdAt: string;
  sentAt?: string;
  recipients: CampaignRecipient[];
}

/** One email in a sequence: wait this long (after joining, or after the previous email), then send. */
export interface SequenceStep {
  id: string;
  amount: number;
  unit: "minutes" | "hours" | "days";
  templateId: string;
}

export interface Enrollment {
  contactId: string;
  /** Index of the next email to send. */
  step: number;
  nextAt: string;
  status: "active" | "done" | "stopped";
  reason?: string;
  startedAt: string;
}

/** A series of emails over days. Stops when the person replies, books, buys or unsubscribes. */
export interface Sequence {
  id: string;
  name: string;
  enabled: boolean;
  /** People join when they get this tag ("" = only from an automation step). */
  startTag: string;
  /** When it was switched on: only tags added after this count, so turning it on never emails your whole list. */
  activeSince: string;
  stopOn: { reply: boolean; booked: boolean; won: boolean };
  steps: SequenceStep[];
  enrollments: Enrollment[];
  createdAt: string;
}

export interface Db {
  version: 7;
  settings: Settings;
  providers: Provider[];
  agents: Agent[];
  automations: Automation[];
  contacts: Contact[];
  conversations: Conversation[];
  google: GoogleConnection;
  bookings: Booking[];
  email: EmailConfig;
  templates: EmailTemplate[];
  /** When bulk emails went out (last 24 hours), for the daily limit. */
  emailLog: string[];
  /** Random secret for signing unsubscribe and tracking links. */
  secret: string;
  campaigns: Campaign[];
  sequences: Sequence[];
  channels: ChannelsConfig;
  /** Meta events waiting to be handled. Almost always empty. */
  inbound: InboundEvent[];
}

// ---------- Labels ----------

export const CHANNELS: Channel[] = ["instagram", "messenger", "whatsapp", "website", "email"];

export const META_CHANNELS: MetaChannel[] = ["instagram", "messenger", "whatsapp"];
export const isMeta = (c: Channel): c is MetaChannel => (META_CHANNELS as Channel[]).includes(c);

export const CHANNEL_LABEL: Record<Channel, string> = {
  instagram: "Instagram",
  messenger: "Messenger",
  whatsapp: "WhatsApp",
  website: "Website",
  email: "Email",
};

export const TRIGGER_LABEL: Record<Trigger, string> = {
  comment: "comments on a post",
  dm: "sends a DM",
  story_reply: "replies to my story",
  mention: "mentions me in a story",
};

export const STAGES: Stage[] = ["new", "qualified", "booked", "won", "lost"];

export const STAGE_LABEL: Record<Stage, string> = {
  new: "New",
  qualified: "Qualified",
  booked: "Call booked",
  won: "Won",
  lost: "Not a fit",
};
