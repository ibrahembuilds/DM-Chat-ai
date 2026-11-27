import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetGoogleCache } from "@/lib/booking/google";
import { processIncoming } from "@/lib/engine";
import { newStep } from "@/lib/flows";
import { readDb } from "@/lib/store";
import type { Automation, Db, Step } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

let db: Db;
let posts: { url: string; body: string }[];
let failGmail = false;

const SHEETS = "https://www.googleapis.com/auth/drive.file";
const connect = () => (db.google = { clientId: "cid", clientSecret: "s", refreshToken: "rt", email: "owner@gmail.com", calendarId: "primary", scopes: [SHEETS] });

function flow(steps: Step[], extraEdges: Automation["edges"] = []): Automation {
  const edges = [{ id: "e0", from: "trigger", handle: "out", to: steps[0].id }];
  for (let i = 1; i < steps.length; i++) edges.push({ id: `e${i}`, from: steps[i - 1].id, handle: "out", to: steps[i].id });
  return { id: "g", name: "Google flow", enabled: true, trigger: "dm", keywords: ["plan"], steps, edges: [...edges, ...extraEdges], layout: {}, fired: 0 };
}

beforeEach(() => {
  useTempDataDir();
  __resetGoogleCache();
  db = structuredClone(readDb());
  db.settings.booking = { ...db.settings.booking, timeZone: "UTC", noticeHours: 0 };
  posts = [];
  failGmail = false;
  vi.stubGlobal("fetch", async (u: string, init: RequestInit = {}) => {
    const url = String(u);
    if (init.method === "POST" && !url.includes("/token") && !url.includes("freeBusy")) posts.push({ url, body: String(init.body) });
    if (url.includes("/token")) return new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }));
    if (url.includes("freeBusy")) return new Response(JSON.stringify({ calendars: { primary: { busy: [] } } }));
    if (url.includes("gmail") && failGmail) return new Response(JSON.stringify({ error: { message: "boom" } }), { status: 500 });
    if (url.includes("/events")) return new Response(JSON.stringify({ id: "ev1", htmlLink: "https://calendar.google.com/e" }));
    return new Response("{}");
  });
});
afterEach(() => vi.unstubAllGlobals());

const actions = (): Step[] => {
  const gmail = { ...newStep("gmail"), subject: "Your plan, {name}", body: "Hi {name}, here it is." } as Step;
  const sheet = { ...newStep("sheet"), title: "Leads", sheetId: "sh1", sheetUrl: "https://docs.google.com/x" } as Step;
  const event = { ...newStep("event"), title: "Call {name}", amount: 2, unit: "hours" } as Step;
  return [gmail, sheet, event];
};
const send = (text: string, mode: "live" | "dry" = "live") =>
  processIncoming(db, { channel: "instagram", trigger: "dm", customer: "jess.lifts", text }, { booking: { calendar: mode } });
const withEmail = () => {
  const c = db.contacts.find((x) => x.handles.instagram === "jess.lifts")!;
  c.email = "jess@example.com";
  c.name = "Jess";
};

describe("Gmail, Sheets and Calendar steps", () => {
  it("live: really sends the email, adds the row and the event", async () => {
    connect();
    withEmail();
    db.automations = [flow(actions())];
    const r = await send("send me the plan");
    const gmail = posts.find((p) => p.url.includes("gmail"))!;
    const mime = Buffer.from(JSON.parse(gmail.body).raw, "base64url").toString("utf8");
    expect(mime).toContain("To: jess@example.com");
    expect(mime).toContain("Subject: Your plan, Jess");
    const row = JSON.parse(posts.find((p) => p.url.includes("sheets"))!.body).values[0];
    expect(row.slice(1, 3)).toEqual(["Jess", "jess@example.com"]);
    const ev = posts.find((p) => p.url.includes("/events"))!;
    expect(ev.url).toContain("sendUpdates=none");
    expect(JSON.parse(ev.body).summary).toBe("Call Jess");
    expect(r.trace.map((t) => t.text).join("\n")).toMatch(/Emailed jess@example\.com/);
  });

  it("test runs never write to Google", async () => {
    connect();
    withEmail();
    db.automations = [flow(actions())];
    const r = await send("send me the plan", "dry");
    expect(posts).toEqual([]);
    const trace = r.trace.map((t) => t.text).join("\n");
    expect(trace).toContain("Test: would email jess@example.com “Your plan, Jess”");
    expect(trace).toContain("Test: would add a row to “Leads”");
    expect(trace).toContain("Test: would add “Call Jess” to your calendar");
  });

  it("the Channels test console doesn't email, write rows or add events either", async () => {
    connect();
    withEmail();
    db.automations = [flow(actions())];
    const r = await processIncoming(db, { channel: "instagram", trigger: "dm", customer: "jess.lifts", text: "plan" }, { booking: { calendar: "live", test: true } });
    expect(posts).toEqual([]);
    expect(r.trace.map((t) => t.text).join("\n")).toContain("Test: would email jess@example.com");
  });

  it("without Google, notes it in the chat and keeps going", async () => {
    withEmail();
    const msg = { ...newStep("message"), text: "Done!" } as Step;
    db.automations = [flow([...actions(), msg])];
    const r = await send("plan please");
    const notes = r.convo.messages.filter((m) => m.author === "system").map((m) => m.text);
    expect(notes).toContain("Email not sent: connect Google in Settings.");
    expect(r.convo.messages.at(-1)!.text).toBe("Done!");
    expect(posts).toEqual([]);
  });

  it("a Google error is logged and the flow continues", async () => {
    connect();
    withEmail();
    failGmail = true;
    const msg = { ...newStep("message"), text: "Still here" } as Step;
    db.automations = [flow([actions()[0], msg])];
    const r = await send("plan");
    expect(r.trace.some((t) => t.kind === "error" && t.text.includes("Couldn't send the email"))).toBe(true);
    expect(r.convo.messages.at(-1)!.text).toBe("Still here");
  });

  it("skips the email when the contact has none, and Sheets without permission", async () => {
    connect();
    db.google.scopes = [];
    db.automations = [flow(actions().slice(0, 2))];
    const r = await send("plan");
    const trace = r.trace.map((t) => t.text).join("\n");
    expect(trace).toContain("No email for this contact yet, so the email was skipped");
    expect(trace).toContain("Reconnect Google in Settings to allow Google Sheets");
    expect(posts).toEqual([]);
  });
});

describe("Offer booking times step", () => {
  function bookingFlow() {
    const book = newStep("book");
    const yes = { ...newStep("message"), text: "See you there!" } as Step;
    const human = newStep("human");
    const a = flow([book]);
    a.steps.push(yes, human);
    a.edges.push({ id: "y", from: book.id, handle: "booked", to: yes.id }, { id: "n", from: book.id, handle: "other", to: human.id });
    db.automations = [a];
  }

  it("offers times, asks for the email, books, and follows Booked", async () => {
    bookingFlow();
    const first = await send("tell me about the plan");
    const offer = first.convo.messages.at(-1)!;
    expect(offer.options).toHaveLength(3);
    const ask = await send(offer.options![0]);
    expect(ask.convo.messages.at(-1)!.text).toMatch(/email/i);
    const done = await send("jess@example.com");
    const card = done.convo.messages.find((m) => m.booking);
    expect(card?.booking?.status).toBe("confirmed");
    expect(done.convo.messages.at(-1)!.text).toBe("See you there!");
    expect(done.convo.stage).toBe("booked");
    expect(db.bookings).toHaveLength(1);
  });

  it("anything else follows the other path", async () => {
    bookingFlow();
    await send("plan?");
    const r = await send("none of those work for me");
    expect(r.convo.status).toBe("needs_you");
    expect(db.bookings).toHaveLength(0);
  });
});
