"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { BookingCard } from "@/components/booking/booking-card";
import { SetupChecklist } from "@/components/setup-checklist";
import type { replyWindow } from "@/lib/channels/deliver";
import type { SetupStatus } from "@/lib/setup";
import { AGENT_HEX, AgentAvatar, Button, Drawer, ChannelIcon, ChannelTag, PersonAvatar, Select, Textarea, cx } from "@/components/ui";
import { Icon } from "@/components/shell";
import { api, errorText, timeAgo, useAgents, usePoll, type AgentWithStats } from "@/lib/client";
import type { Attachment, Contact, Conversation, Message, Stage, Status } from "@/lib/types";
import { STAGES, STAGE_LABEL } from "@/lib/types";

type Row = Omit<Conversation, "messages"> & { last: Message | null };
type Chat = Conversation & { contact: Contact | null; window: ReturnType<typeof replyWindow> };
type Filter = "all" | Status;

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "needs_you", label: "Needs you" },
  { id: "agent", label: "Agents" },
  { id: "done", label: "Done" },
];

export default function InboxPage() {
  return (
    <Suspense>
      <Inbox />
    </Suspense>
  );
}

function Inbox() {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  // /?chat=<id> opens a chat directly (used by links from the Contacts page).
  const [openId, setOpenId] = useState<string | null>(useSearchParams().get("chat"));
  // Filtering happens on the server; typing is deferred so the list never blocks the keyboard.
  const q = useDeferredValue(query.trim());
  const params = new URLSearchParams({ ...(filter !== "all" && { status: filter }), ...(q && { q }) }).toString();
  const list = usePoll<{ items: Row[]; counts: { needs_you: number } }>(`/api/conversations${params ? `?${params}` : ""}`);
  const { data: agents } = useAgents();
  const agentById = useMemo(() => new Map((agents ?? []).map((a) => [a.id, a])), [agents]);

  const rows = list.data?.items ?? [];
  const counts = { needs_you: list.data?.counts.needs_you ?? 0 };

  return (
    <div className="flex h-full">
      {/* Chat list */}
      <aside className={cx("w-full flex-col border-r border-line md:flex md:w-[320px] md:shrink-0", openId ? "hidden" : "flex")}>
        <div className="space-y-3 border-b border-line px-4 pt-5 pb-3">
          <h1 className="text-lg font-semibold tracking-tight">Inbox</h1>
          <div className="relative">
            <span className="absolute top-2.5 left-2.5 text-faint">
              <Icon d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4-4" size={15} />
            </span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search people"
              aria-label="Search people"
              className="h-9 w-full rounded-lg bg-subtle pr-3 pl-8 text-sm placeholder:text-faint focus:ring-1 focus:ring-line-strong focus:outline-none"
            />
          </div>
          <div role="tablist" aria-label="Filter chats" className="flex gap-1">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                role="tab"
                aria-selected={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={cx(
                  "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] font-medium",
                  filter === f.id ? "bg-hover text-text" : "text-muted hover:text-text",
                )}
              >
                {f.label}
                {f.id === "needs_you" && counts.needs_you > 0 && <span className="text-danger">{counts.needs_you}</span>}
              </button>
            ))}
          </div>
        </div>

        <ul className="min-h-0 flex-1 overflow-auto p-2">
          {!list.data && list.error && <li className="px-4 py-12 text-center text-[13px] text-danger">{list.error}</li>}
          {list.data && rows.length === 0 && (
            <li className="px-4 py-12 text-center text-[13px] text-muted">
              {q ? (
                `Nobody called “${q}”${filter === "all" ? "" : " here"}.`
              ) : filter === "needs_you" ? (
                "Nothing needs you right now."
              ) : filter === "all" ? (
                <>
                  No chats yet.{" "}
                  <Link href="/channels#test" className="font-medium text-text underline">
                    Send a test message
                  </Link>
                </>
              ) : (
                "No chats here."
              )}
            </li>
          )}
          {rows.map((r) => {
            const agent = r.agentId ? agentById.get(r.agentId) : undefined;
            return (
              <li key={r.id}>
                <button
                  onClick={() => setOpenId(r.id)}
                  className={cx("flex w-full gap-3 rounded-lg px-3 py-2.5 text-left transition", openId === r.id ? "bg-hover" : "hover:bg-panel")}
                >
                  <span className="relative shrink-0 self-start">
                    <PersonAvatar name={r.customer} size={36} />
                    <span className="absolute -right-1 -bottom-1 grid h-[18px] w-[18px] place-items-center rounded-full border border-line bg-bg text-muted">
                      <ChannelIcon channel={r.channel} size={10} />
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className={cx("truncate", r.unread ? "font-semibold" : "font-medium")}>{r.customer}</span>
                      {r.status === "needs_you" && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger" aria-label="Needs you" />}
                      <span className="ml-auto shrink-0 text-xs text-faint">{timeAgo(r.updatedAt)}</span>
                    </span>
                    <span className={cx("mt-0.5 block truncate text-[13px]", r.unread ? "text-text" : "text-muted")}>{preview(r.last, agentById)}</span>
                    <span className="mt-1.5 flex items-center gap-2 text-xs text-faint">
                      {agent ? (
                        <span className="flex items-center gap-1">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ background: AGENT_HEX[agent.color] }} />
                          {agent.name}
                        </span>
                      ) : (
                        <span>No agent</span>
                      )}
                      <span>·</span>
                      <span>{STAGE_LABEL[r.stage]}</span>
                      {r.unread > 0 && <span className="ml-auto rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-text">{r.unread}</span>}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {/* Conversation */}
      <section className={cx("min-w-0 flex-1 md:flex", openId ? "flex" : "hidden")}>
        {openId ? (
          <Thread key={openId} id={openId} agents={agents ?? []} onBack={() => setOpenId(null)} onChange={list.refresh} />
        ) : (
          <Welcome />
        )}
      </section>
    </div>
  );
}

function preview(m: Message | null, agents: Map<string, AgentWithStats>) {
  if (!m) return "No messages yet";
  const who =
    m.author === "agent" ? `${agents.get(m.agentId ?? "")?.name ?? "Agent"}: ` : m.author === "you" ? "You: " : m.author === "automation" ? "Automation: " : "";
  return who + m.text.replace(/\n/g, " ");
}

function Welcome() {
  const { data } = usePoll<SetupStatus>("/api/setup", 15000);
  if (data && (data.dismissed || data.doneRequired === data.required)) {
    return <p className="m-auto p-8 text-center text-[13px] text-muted">Pick a chat on the left.</p>;
  }
  return (
    <div className="m-auto w-full max-w-lg p-8">
      <h2 className="text-lg font-semibold tracking-tight">Get set up</h2>
      <p className="mt-1 mb-5 text-[13px] text-muted">Pick a chat on the left, or finish these steps.</p>
      <SetupChecklist compact />
    </div>
  );
}

const ATTACHMENT: Record<Attachment["kind"], string> = { photo: "photo", video: "video", audio: "voice message", file: "file", sticker: "sticker", location: "location", post: "post", story: "story" };

/** Links to what the customer sent. They point at Meta and stop working after a while. */
function Attachments({ items }: { items: Attachment[] }) {
  const open = items.filter((a) => a.url);
  if (!open.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {open.map((a, i) => (
        <a key={i} href={a.url} target="_blank" rel="noreferrer" className="rounded-full border border-line px-2.5 py-0.5 text-xs font-medium hover:border-text">
          Open {ATTACHMENT[a.kind]}
        </a>
      ))}
    </div>
  );
}

function Bubble({ m, agent, onRetry }: { m: Message; agent?: AgentWithStats; onRetry: () => void }) {
  if (m.author === "system") {
    return (
      <div className="rise flex items-center gap-3 py-1 text-xs text-faint">
        <span className="h-px flex-1 bg-line" />
        {m.text}
        <span className="h-px flex-1 bg-line" />
      </div>
    );
  }
  if (m.author === "customer") {
    return (
      <div className="rise flex flex-col items-start">
        {m.context && <span className="mb-1 text-xs text-faint">{m.context}</span>}
        <div dir="auto" className="max-w-[78%] rounded-2xl rounded-bl-md bg-subtle px-3.5 py-2 leading-relaxed whitespace-pre-wrap">{m.text}</div>
        {m.attachments && <Attachments items={m.attachments} />}
        <span className="mt-1 text-[11px] text-faint">{timeAgo(m.at)}</span>
      </div>
    );
  }
  const failed = m.deliveryError ?? m.emailError;
  const label = m.author === "agent" ? (agent?.name ?? "Agent") : m.author === "automation" ? "Automation" : "You";
  return (
    <div className="rise flex flex-col items-end">
      <span className="mb-1 flex items-center gap-1.5 text-xs text-muted">
        {m.author === "agent" && agent && <AgentAvatar name={agent.name} color={agent.color} size={16} />}
        {m.author === "automation" && <Icon d="M13 3 5 14h6l-1 7 8-11h-6z" size={12} />}
        {label}
      </span>
      <div
        className={cx(
          "max-w-[78%] rounded-2xl rounded-br-md px-3.5 py-2 leading-relaxed whitespace-pre-wrap",
          m.author === "you" && "bg-primary text-primary-text",
          m.author === "automation" && "border border-dashed border-line-strong",
          m.author === "agent" && "border border-line bg-bg shadow-soft",
        )}
        style={m.author === "agent" && agent ? { borderColor: `color-mix(in srgb, ${AGENT_HEX[agent.color]} 35%, var(--line))` } : undefined}
        dir="auto"
      >
        {m.text}
      </div>
      {m.options && m.options.length > 0 && (
        <div className="mt-1.5 flex max-w-[78%] flex-wrap justify-end gap-1">
          {m.options.map((o) => (
            <span key={o} className="rounded-full border border-line px-2.5 py-0.5 text-[11px] text-muted">
              {o}
            </span>
          ))}
        </div>
      )}
      {m.booking && <BookingCard booking={m.booking} />}
      {m.sources && m.sources.length > 0 && (
        <span className="mt-1 max-w-[78%] truncate text-right text-[11px] text-faint">
          Sources:{" "}
          {m.sources.map((s, i) => (
            <span key={s.url ?? s.title}>
              {i > 0 && " · "}
              {s.url ? (
                <a href={s.url} target="_blank" rel="noreferrer" className="hover:underline">
                  {s.title}
                </a>
              ) : (
                s.title
              )}
            </span>
          ))}
        </span>
      )}
      {failed ? (
        <span role="alert" className="mt-1 max-w-[78%] text-right text-xs text-danger">
          Not delivered: {failed}{" "}
          <button onClick={onRetry} className="font-medium underline">
            Try again
          </button>
        </span>
      ) : (
        <span className="mt-1 text-[11px] text-faint">
          {timeAgo(m.at)}
          {m.receipt && ` · ${m.receipt === "read" ? "Read" : "Delivered"}`}
        </span>
      )}
    </div>
  );
}

function Thread({ id, agents, onBack, onChange }: { id: string; agents: AgentWithStats[]; onBack: () => void; onChange: () => void }) {
  const { data: convo, setData, error, refresh } = usePoll<Chat>(`/api/conversations/${id}`);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"send" | "draft" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const count = convo?.messages.length ?? 0;
  const agent = agents.find((a) => a.id === convo?.agentId);
  /** Meta wouldn't deliver a reply right now. */
  const blocked = Boolean(convo && !convo.window.open && !convo.window.late);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [count]);
  useEffect(() => {
    if (convo?.unread) api(`/api/conversations/${id}`, { method: "POST", json: { action: "read" } }).then(onChange, () => undefined);
  }, [convo?.unread, id, onChange]);

  async function act(json: object) {
    setProblem(null);
    try {
      setData(await api<Chat>(`/api/conversations/${id}`, { method: "POST", json }));
      onChange();
      return true;
    } catch (e) {
      setProblem(errorText(e));
      return false;
    }
  }

  async function send() {
    if (!text.trim() || busy || blocked) return;
    setBusy("send");
    // Keep what they typed when it didn't go through.
    if (await act({ action: "send", text })) setText("");
    setBusy(null);
  }

  async function draft() {
    setBusy("draft");
    setProblem(null);
    try {
      setText((await api<{ text: string }>(`/api/conversations/${id}`, { method: "POST", json: { action: "draft" } })).text);
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  if (!convo) return <p className={cx("m-auto p-8", error ? "text-muted" : "text-faint")}>{error ?? "Loading…"}</p>;

  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-[60px] shrink-0 items-center gap-2 border-b border-line px-3 sm:gap-3 sm:px-4">
          <button onClick={onBack} className="-ml-1 rounded-md p-1 text-muted hover:bg-hover md:hidden" aria-label="Back to chats">
            <Icon d="M15 18l-6-6 6-6" />
          </button>
          <div className="min-w-0">
            <h2 className="truncate font-semibold">{convo.customer}</h2>
            <ChannelTag channel={convo.channel} />
          </div>
          <div className="ml-auto flex items-center gap-2">
            {convo.status === "needs_you" && (
              <Button variant="secondary" size="sm" onClick={() => act({ action: "status", status: "agent" })} disabled={!agent}>
                Hand back<span className="hidden sm:inline">to {agent?.name ?? "agent"}</span>
              </Button>
            )}
            {convo.status === "agent" && (
              <Button variant="secondary" size="sm" onClick={() => act({ action: "status", status: "needs_you" })}>
                Take over
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => act({ action: "status", status: convo.status === "done" ? "agent" : "done" })}>
              <Icon d={convo.status === "done" ? "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" : "M5 12l5 5L20 7"} size={14} />
              {convo.status === "done" ? "Reopen" : "Done"}
            </Button>
            <Button variant="ghost" size="sm" className="px-1.5 xl:hidden" onClick={() => setDetails(true)} aria-label="Contact, agent and notes" title="Contact, agent and notes">
              <Icon d="M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z" size={16} />
            </Button>
          </div>
        </header>

        {convo.status === "needs_you" &&
          (convo.messages.findLast((m) => m.author !== "system")?.author === "you" ? (
            <p className="border-b border-line bg-panel px-4 py-2 text-[13px] text-muted">You&apos;re answering this chat. {agent && `${agent.name} stays quiet until you hand it back.`}</p>
          ) : (
            <p className="flex items-center gap-2 border-b border-line bg-danger-soft px-4 py-2 text-[13px] text-danger">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger" />
              This chat needs you. {agent ? `${agent.name} is paused here.` : "No agent is assigned."}
            </p>
          ))}

        <div className="min-h-0 flex-1 space-y-4 overflow-auto px-4 py-6 md:px-10">
          {convo.messages.map((m) => (
            <Bubble key={m.id} m={m} agent={m.agentId ? agents.find((a) => a.id === m.agentId) : undefined} onRetry={() => act({ action: "retry", messageId: m.id })} />
          ))}
          <div ref={endRef} />
        </div>

        <footer className="shrink-0 p-3 md:px-6 md:pb-5">
          {problem && (
            <p role="alert" className="mb-2 text-[13px] text-danger">
              {problem}
            </p>
          )}
          <WindowNote w={convo.window} />
          <div className="rounded-xl border border-line-strong bg-bg focus-within:border-text">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={2}
              placeholder={convo.status === "agent" ? "Reply yourself to take over…" : "Write a reply…"}
              aria-label="Reply"
              className="block w-full resize-none bg-transparent px-3.5 pt-3 leading-relaxed placeholder:text-faint focus:outline-none"
            />
            <div className="flex items-center gap-2 px-2 pb-2">
              <Button variant="ghost" size="sm" onClick={draft} disabled={busy !== null || !agent}>
                <Icon d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z" size={14} />
                {busy === "draft" ? "Writing…" : `Draft with ${agent?.name ?? "AI"}`}
              </Button>
              <span className="ml-auto hidden text-xs text-faint sm:block">Enter to send</span>
              <Button size="sm" onClick={send} disabled={busy !== null || !text.trim() || blocked}>
                {busy === "send" ? "Sending…" : "Send"}
              </Button>
            </div>
          </div>
        </footer>
      </div>

      <aside className="hidden w-[288px] shrink-0 overflow-auto border-l border-line bg-panel p-5 xl:block">
        <LeadPanel convo={convo} agents={agents} act={act} onContactSaved={refresh} />
      </aside>
      {details && (
        <Drawer title="Details" onClose={() => setDetails(false)}>
          <LeadPanel convo={convo} agents={agents} act={act} onContactSaved={refresh} />
        </Drawer>
      )}
    </>
  );
}

/** Meta's reply rules for this chat, said only when they matter. */
function WindowNote({ w }: { w: Chat["window"] }) {
  const text = w.comment ? "They only commented so far, so you can send one private message. You can write more once they answer." : !w.open ? w.why : null;
  if (!text) return null;
  return <p className="mb-2 rounded-lg bg-panel px-3 py-2 text-[13px] text-warn">{text}</p>;
}

/** Contact, agent, stage and notes: beside the chat on wide screens, in a drawer on small ones. */
function LeadPanel({ convo, agents, act, onContactSaved }: { convo: Chat; agents: AgentWithStats[]; act: (json: object) => Promise<boolean>; onContactSaved: () => void }) {
  const [notes, setNotes] = useState(convo.notes);
  const [editing, setEditing] = useState(false);
  const shownNotes = editing ? notes : convo.notes;

  return (
    <div>
      <div className="flex items-center gap-3">
        <PersonAvatar name={convo.contact?.name || convo.customer} size={40} />
        <div className="min-w-0">
          <p className="truncate font-semibold">{convo.contact?.name || convo.customer}</p>
          <p className="text-xs text-muted">First message {timeAgo(convo.createdAt) === "now" ? "just now" : `${timeAgo(convo.createdAt)} ago`}</p>
        </div>
      </div>

      {convo.contact && <ContactBox key={convo.contact.id + convo.contact.updatedAt} contact={convo.contact} onSaved={onContactSaved} />}

      <div className="mt-6 space-y-1.5">
        <p className="text-xs font-medium text-muted">Agent</p>
        <Select
          aria-label="Agent on this chat"
          value={convo.agentId ?? ""}
          onChange={(e) => act({ action: "assign", agentId: e.target.value || null })}
          className="bg-bg"
        >
          <option value="">No agent (you handle it)</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}: {a.role === "setter" ? "DM Setter" : a.role === "support" ? "Support" : a.role === "sales" ? "Sales" : "Custom"}
            </option>
          ))}
        </Select>
      </div>

      <div className="mt-6">
        <p className="mb-2 text-xs font-medium text-muted">Lead stage</p>
        <div className="space-y-0.5" role="radiogroup" aria-label="Lead stage">
          {STAGES.map((s: Stage) => (
            <button
              key={s}
              role="radio"
              aria-checked={convo.stage === s}
              onClick={() => act({ action: "stage", stage: s })}
              className={cx("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px]", convo.stage === s ? "bg-bg shadow-soft" : "text-muted hover:bg-hover")}
            >
              <span className={cx("h-3.5 w-3.5 rounded-full border", convo.stage === s ? "border-[4px] border-text" : "border-line-strong")} />
              {STAGE_LABEL[s]}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-6 space-y-1.5">
        <p className="text-xs font-medium text-muted">Notes</p>
        <Textarea
          rows={5}
          value={shownNotes}
          placeholder="The agent writes what it learns here. You can edit it."
          onFocus={() => {
            setNotes(convo.notes);
            setEditing(true);
          }}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => {
            setEditing(false);
            if (notes !== convo.notes) act({ action: "notes", notes });
          }}
          className="bg-bg text-[13px]"
        />
      </div>
    </div>
  );
}

function ContactBox({ contact, onSaved }: { contact: Contact; onSaved: () => void }) {
  const [c, setC] = useState({ email: contact.email, phone: contact.phone, tags: contact.tags.join(", ") });
  const dirty = c.email !== contact.email || c.phone !== contact.phone || c.tags !== contact.tags.join(", ");
  const custom = Object.entries(contact.fields);
  const [problem, setProblem] = useState<string | null>(null);

  async function save() {
    setProblem(null);
    try {
      await api("/api/contacts", {
        method: "POST",
        json: { id: contact.id, email: c.email.trim(), phone: c.phone.trim(), tags: c.tags.split(",").map((t) => t.trim()).filter(Boolean) },
      });
      onSaved();
    } catch (e) {
      setProblem(errorText(e));
    }
  }

  const row = "h-8 w-full rounded-md border border-transparent bg-transparent px-2 text-[13px] hover:border-line focus:border-text focus:bg-bg focus:outline-none";
  return (
    <div className="mt-6">
      <div className="mb-1.5 flex items-center justify-between">
        <p className="text-xs font-medium text-muted">Contact</p>
        <Link href={`/contacts?id=${contact.id}`} className="text-xs text-muted hover:text-text hover:underline">
          Open →
        </Link>
      </div>
      <div className="-mx-2 space-y-0.5">
        <input aria-label="Email" placeholder="Add email" className={row} value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} />
        <input aria-label="Phone" placeholder="Add phone" className={row} value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} />
        <input aria-label="Tags" placeholder="Add tags" className={row} value={c.tags} onChange={(e) => setC({ ...c, tags: e.target.value })} />
      </div>
      {custom.length > 0 && (
        <dl className="mt-2 space-y-1 text-[13px]">
          {custom.map(([k, v]) => (
            <div key={k} className="flex gap-2">
              <dt className="text-faint">{k}</dt>
              <dd className="truncate">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {problem && <p className="mt-2 text-xs text-danger">{problem}</p>}
      {dirty && (
        <Button size="sm" className="mt-2" onClick={save}>
          Save contact
        </Button>
      )}
    </div>
  );
}
