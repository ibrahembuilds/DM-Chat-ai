"use client";

import { Bot, CircleCheck, CircleX, KeyRound } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, Card, CopyLine, cx, Field, Input, Select, Tabs } from "@/components/ui";
import { api, errorText, timeAgo } from "@/lib/client";
import type { Access, McpView } from "@/lib/mcp/access";

type View = McpView & { url: string; online: boolean; key?: string };
type App = "claude" | "chatgpt" | "code" | "other";

const ACCESS_LABEL: Record<Access, string> = { manage: "Full control", read: "Look only" };
const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="font-medium text-text underline underline-offset-2">
    {children}
  </a>
);
const B = ({ children }: { children: ReactNode }) => <strong className="font-medium text-text">{children}</strong>;

/** Settings → Claude & ChatGPT: let your own AI run this app through MCP. */
export function ConnectAgents() {
  const [v, setV] = useState<View | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [app, setApp] = useState<App>("claude");

  const load = useCallback(() => api<View>("/api/mcp").then(setV, (e) => setProblem(errorText(e))), []);
  useEffect(() => {
    load();
    // You connect in another tab: show it when you come back.
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [load]);

  return (
    <Card
      id="agents-access"
      title="Claude, ChatGPT and other agents"
      description="Let the AI you already use run this app: read and answer chats, build automations, change your agents, book calls and send emails. Just ask it."
    >
      {!v ? (
        <p className="text-[13px] text-muted">{problem ?? "Loading…"}</p>
      ) : (
        <div className="space-y-6">
          <div className="space-y-2">
            <p className="text-[13px] font-medium">Your address</p>
            <CopyLine value={v.url} label="address" />
            {!v.online && (
              <p className="text-[13px] text-muted">
                This address only works on your own computer, so Claude Code and Cursor can use it. Claude and ChatGPT connect over the internet: they need this app on a server with an https address.
              </p>
            )}
          </div>

          <div>
            <Tabs<App>
              value={app}
              onChange={setApp}
              tabs={[
                { id: "claude", label: "Claude" },
                { id: "chatgpt", label: "ChatGPT" },
                { id: "code", label: "Claude\u00a0Code" },
                { id: "other", label: "Other" },
              ]}
            />
            <div className="pt-4">
              <Steps app={app} url={v.url} />
            </div>
          </div>

          <Connections v={v} onChange={setV} />
          <NewKey onChange={setV} shown={v.key} />
          {v.activity.length > 0 && <Activity items={v.activity} />}
        </div>
      )}
    </Card>
  );
}

function Steps({ app, url }: { app: App; url: string }) {
  const steps: Record<App, ReactNode[]> = {
    claude: [
      <>
        Open <Out href="https://claude.ai/customize/connectors">Claude&apos;s connectors</Out>, press <B>Add</B>, then <B>Add custom connector</B>.
      </>,
      <>Paste your address, continue, and add it.</>,
      <>
        Press <B>Connect</B>. This app opens and asks if that&apos;s okay: press <B>Allow</B>.
      </>,
      <>In a chat, ask: “Which customers are waiting for me? Draft an answer for each.”</>,
    ],
    chatgpt: [
      <>
        Open <Out href="https://chatgpt.com/plugins">ChatGPT&apos;s plugins</Out>, press the plus, then <B>Add custom MCP server</B>.
      </>,
      <>
        Name it <B>DM AI CHAT</B>, paste your address, and choose <B>OAuth</B>.
      </>,
      <>
        Create and install it. This app opens and asks if that&apos;s okay: press <B>Allow</B>.
      </>,
      <>In a chat, type @, pick DM AI CHAT, and ask: “Which customers are waiting for me?”</>,
    ],
    code: [
      <div key="add" className="space-y-2">
        <p>Run this in your terminal:</p>
        <CopyLine value={`claude mcp add --transport http dm-ai-chat ${url}`} label="command" />
      </div>,
      <>
        In Claude Code, type <B>/mcp</B>, pick dm-ai-chat, and sign in. This app opens and asks if that&apos;s okay: press <B>Allow</B>.
      </>,
    ],
    other: [
      <>Any app that speaks MCP over HTTP works: Cursor, n8n, the OpenAI and Claude APIs, or your own code. Give it your address.</>,
      <>
        If it can sign in (OAuth), press <B>Allow</B> when this app asks. If it wants a key, make one below and send it as <code className="font-mono text-xs">Authorization: Bearer …</code>
      </>,
    ],
  };
  return (
    <ol className="space-y-3 text-[13px] text-muted">
      {steps[app].map((s, i) => (
        <li key={i} className="flex gap-3">
          <span aria-hidden className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-line-strong text-[11px] font-semibold">
            {i + 1}
          </span>
          <div className="min-w-0 flex-1">{s}</div>
        </li>
      ))}
    </ol>
  );
}

function Connections({ v, onChange }: { v: View; onChange: (v: View) => void }) {
  if (!v.connections.length) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-[13px] font-medium">Connected</h3>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {v.connections.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-3 py-2.5">
            {c.kind === "key" ? <KeyRound size={16} className="shrink-0 text-muted" /> : <Bot size={16} className="shrink-0 text-muted" />}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{c.name}</p>
              <p className="text-xs text-muted">
                {ACCESS_LABEL[c.access]}
                {c.host && ` · ${c.host}`} · {c.lastUsedAt ? `used ${timeAgo(c.lastUsedAt)}` : "not used yet"}
              </p>
            </div>
            <Button
              size="sm"
              variant="danger"
              aria-label={`Remove ${c.name}`}
              onClick={async () => {
                if (window.confirm(`Remove ${c.name}? It can't open this app anymore.`)) onChange(await api<View>(`/api/mcp?id=${c.id}`, { method: "DELETE" }));
              }}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">Changing your password removes all of them.</p>
    </div>
  );
}

function NewKey({ onChange, shown }: { onChange: (v: View) => void; shown?: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [access, setAccess] = useState<Access>("manage");
  const [problem, setProblem] = useState<string | null>(null);

  if (shown) {
    return (
      <div role="status" className="space-y-2 rounded-lg border border-line-strong p-3">
        <p className="text-[13px] font-medium">Copy your key now. It&apos;s only shown once.</p>
        <CopyLine value={shown} label="access key" />
        <p className="text-xs text-muted">Whoever has it can use this app, so treat it like a password.</p>
      </div>
    );
  }
  if (!open) {
    return (
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <KeyRound size={13} /> New access key
      </Button>
    );
  }
  return (
    <form
      className="space-y-3 rounded-lg border border-line p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setProblem(null);
        try {
          onChange(await api<View>("/api/mcp", { method: "POST", json: { name, access } }));
          setOpen(false);
          setName("");
        } catch (err) {
          setProblem(errorText(err));
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="What is it for?" htmlFor="key-name">
          <Input id="key-name" autoFocus placeholder="n8n" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="What may it do?" htmlFor="key-access">
          <Select id="key-access" value={access} onChange={(e) => setAccess(e.target.value as Access)}>
            <option value="manage">Full control</option>
            <option value="read">Look only</option>
          </Select>
        </Field>
      </div>
      {problem && <p className="text-[13px] text-danger">{problem}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!name.trim()}>
          Make key
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function Activity({ items }: { items: View["activity"] }) {
  const [all, setAll] = useState(false);
  return (
    <div className="space-y-2">
      <h3 className="text-[13px] font-medium">What they did</h3>
      <ul className="space-y-1.5 text-[13px]">
        {items.slice(0, all ? 20 : 5).map((a, i) => (
          <li key={`${a.at}-${i}`} className="flex items-baseline gap-2">
            {a.ok ? <CircleCheck size={13} aria-label="Done" className="shrink-0 translate-y-0.5 text-ok" /> : <CircleX size={13} aria-label="Didn't work" className="shrink-0 translate-y-0.5 text-danger" />}
            <span className={cx("min-w-0 flex-1", !a.ok && "text-muted")}>
              {a.what} <span className="text-muted">by {a.who}</span>
            </span>
            <span className="shrink-0 text-xs text-muted">{timeAgo(a.at)}</span>
          </li>
        ))}
      </ul>
      {items.length > 5 && !all && (
        <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
          Show more
        </Button>
      )}
    </div>
  );
}
