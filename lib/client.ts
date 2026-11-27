"use client";

import { useCallback, useEffect, useState } from "react";
import type { Agent } from "./types";

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    // Revalidate with the server's ETag: unchanged data comes back as a tiny 304 and is served from cache.
    cache: "no-cache",
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** Fetch now and every `ms` while the tab is visible. Pass null to pause. */
export function usePoll<T>(url: string | null, ms = 2500) {
  const [state, setState] = useState<{ url: string | null; data: T | null; error: string | null }>({ url, data: null, error: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!url) return;
    let alive = true;
    const load = async () => {
      try {
        const data = await api<T>(url);
        if (alive) setState({ url, data, error: null });
      } catch (e) {
        if (alive) setState((s) => ({ ...s, url, error: e instanceof Error ? e.message : String(e) }));
      }
    };
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), ms);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [url, ms, tick]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);
  const setData = useCallback((data: T) => setState({ url, data, error: null }), [url]);
  // Data from a previous url is never shown for the new one.
  const fresh = state.url === url;
  return { data: fresh ? state.data : null, error: fresh ? state.error : null, refresh, setData };
}

export type AgentWithStats = Agent & { live: boolean; stats: { chats: number; handedOff: number; wins: number } };

export function useAgents() {
  return usePoll<AgentWithStats[]>("/api/agents", 15000);
}

export function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
