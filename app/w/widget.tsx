"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { fullLabel, viewerZone } from "@/components/booking/format";
import { api, usePoll } from "@/lib/client";
import type { Message } from "@/lib/types";

type View = {
  businessName: string;
  color: string;
  greeting: string;
  messages: { id: string; from: "me" | "them"; ai: boolean; text: string; options?: string[]; booking?: Message["booking"] }[];
};

export function Widget() {
  const v = useSearchParams().get("v") ?? "";
  const { data, setData, error } = usePoll<View>(v ? `/api/widget?v=${v}` : null, 2000);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const count = data?.messages.length ?? 0;

  useEffect(() => {
    document.documentElement.dataset.theme = "light";
  }, []);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [count, sending]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    await sendText(text);
  }

  async function sendText(raw: string) {
    const t = raw.trim();
    if (!t || !data) return;
    setText("");
    setSending(true);
    setData({ ...data, messages: [...data.messages, { id: "pending", from: "me", ai: false, text: t }] });
    try {
      setData(await api<View>("/api/widget", { method: "POST", json: { v, text: t } }));
    } finally {
      setSending(false);
    }
  }

  if (error) return <p className="p-6 text-sm text-muted">Chat is unavailable right now. Please refresh to try again.</p>;
  if (!data) return null;

  return (
    <div className="flex h-dvh flex-col bg-white text-[#0a0a0a]">
      <header className="px-5 py-4 text-white" style={{ background: data.color }}>
        <p className="text-base font-semibold">{data.businessName}</p>
        <p className="text-sm opacity-90">Replies in seconds</p>
      </header>
      <div className="min-h-0 flex-1 space-y-2.5 overflow-auto bg-[#fafafa] px-4 py-4">
        <div className="max-w-[85%] rounded-2xl rounded-bl-md border border-[#ebebec] bg-white px-3.5 py-2 text-sm">{data.greeting}</div>
        {data.messages.map((m) =>
          m.from === "me" ? (
            <div key={m.id} dir="auto" className="rise ml-auto max-w-[85%] rounded-2xl rounded-br-md px-3.5 py-2 text-sm text-white" style={{ background: data.color }}>
              {m.text}
            </div>
          ) : (
            <div key={m.id} className="rise max-w-[85%]">
              <div dir="auto" className="rounded-2xl rounded-bl-md border border-[#ebebec] bg-white px-3.5 py-2 text-sm whitespace-pre-wrap">{m.text}</div>
              {m.booking && (
                <div className="mt-1.5 rounded-xl border border-[#ebebec] bg-white px-3.5 py-2.5 text-sm">
                  <p className="font-medium">{m.booking.status === "cancelled" ? "Call cancelled" : "Call booked ✓"}</p>
                  <p className="text-[#6e6e76]">{fullLabel(m.booking.start, viewerZone())}</p>
                  {m.booking.meetUrl && m.booking.status !== "cancelled" && (
                    <a href={m.booking.meetUrl} target="_blank" rel="noreferrer" className="font-medium underline" style={{ color: data.color }}>
                      Join on Google Meet
                    </a>
                  )}
                </div>
              )}
              {m.options && m.options.length > 0 && m.id === data.messages.at(-1)?.id && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {m.options.map((o) => (
                    <button key={o} type="button" onClick={() => sendText(o)} className="rounded-full border px-3 py-1 text-sm" style={{ borderColor: data.color, color: data.color }}>
                      {o}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ),
        )}
        {sending && <p className="text-xs text-[#6e6e76]">Typing…</p>}
        <div ref={endRef} />
      </div>
      <form onSubmit={send} className="flex gap-2 border-t border-[#ebebec] p-3">
        <input
          aria-label="Message"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Write a message…"
          className="min-w-0 flex-1 rounded-full border border-[#ebebec] px-4 py-2 text-sm focus:outline-none"
          style={{ borderColor: text ? data.color : undefined }}
        />
        <button type="submit" disabled={!text.trim() || sending} className="rounded-full px-4 text-sm font-semibold text-white disabled:opacity-50" style={{ background: data.color }}>
          Send
        </button>
      </form>
      <p className="pb-2 text-center text-[10px] text-[#a1a1a8]">Powered by DM AI CHAT</p>
    </div>
  );
}
