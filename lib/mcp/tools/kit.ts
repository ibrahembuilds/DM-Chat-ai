import type { z } from "zod";
import type { Access } from "../access";

// What every tool is made of. Tools call the same API routes the screens use, so the same checks apply
// and the answers never hold a key or token.

/** The connected app, and the request it came with. */
export interface ToolContext {
  who: string;
  access: Access;
  request: Request;
}

/**
 * read: only looks. write: changes something you can change back. send: reaches a customer or spends money, and can't
 * be undone. delete: removes something. Claude and ChatGPT use this to decide when to ask you first.
 */
export type ToolKind = "read" | "write" | "send" | "delete";

export interface Tool {
  name: string;
  title: string;
  description: string;
  kind: ToolKind;
  input: z.ZodObject;
  run: (input: never, ctx: ToolContext) => Promise<unknown>;
}

/** Defines a tool, with the input's type worked out from its schema. */
export const tool = <S extends z.ZodObject>(t: Omit<Tool, "input" | "run"> & { input: S; run: (input: z.infer<S>, ctx: ToolContext) => Promise<unknown> }): Tool => t as unknown as Tool;

/** A mistake the connected app can fix itself, so the message says how. */
export class ToolError extends Error {}

// Route handlers take different second arguments ({ params }), or none.
type Route = (req: Request, ctx: never) => Response | Promise<Response>;

/** Calls one of the app's own API routes, as if a screen did. */
export async function call<T>(ctx: ToolContext, route: Route, opts: { method?: string; query?: Record<string, string>; body?: unknown; params?: Record<string, string> } = {}): Promise<T> {
  const url = new URL(ctx.request.url);
  url.pathname = "/api";
  url.search = new URLSearchParams(opts.query).toString();
  const headers = new Headers({ "content-type": "application/json" });
  for (const h of ["host", "x-forwarded-proto", "x-forwarded-host", "x-forwarded-for"]) {
    const v = ctx.request.headers.get(h);
    if (v) headers.set(h, v);
  }
  const method = opts.method ?? (opts.body === undefined ? "GET" : "POST");
  const req = new Request(url, { method, headers, ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }) });
  const res = await route(req, { params: Promise.resolve(opts.params ?? {}) } as never);
  const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!res.ok || data?.ok === false) throw new ToolError(data?.error ?? `That didn't work (${res.status}).`);
  return data as T;
}

/** Finds something by id, or says how to get the right id. */
export function find<T extends { id: string }>(items: T[], id: string, what: string, list: string): T {
  const x = items.find((i) => i.id === id);
  if (!x) throw new ToolError(`There's no ${what} with id "${id}". Use ${list} to see them.`);
  return x;
}

/** One page of a list, and how to get the next. */
export function page<T>(items: T[], { limit, offset }: { limit: number; offset: number }) {
  const next = offset + limit;
  return { total: items.length, items: items.slice(offset, next), ...(next < items.length ? { next_offset: next } : {}) };
}

export const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

// Tools use snake_case, the app uses camelCase. Names people made up (contact fields, answers) stay as they are.
const KEEP = new Set(["fields", "answers", "hours"]);
// The API routes already leave secrets out. This makes sure of it, whatever a route sends one day.
const SECRET = /^(api_?key|key|pass|password|secret|client_?secret|app_?secret|instagram_?secret|verify_?token|access_?token|refresh_?token|manage_?token|visitor_?id|resend_?key|brevo_?key)$/i;
const rename = (v: unknown, name: (k: string) => string): unknown => {
  if (Array.isArray(v)) return v.map((x) => rename(x, name));
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k, x]) => x !== undefined && !SECRET.test(k))
      .map(([k, x]) => [name(k), KEEP.has(k) ? x : rename(x, name)]),
  );
};
/** Applied to every tool's answer by lib/mcp/server.ts. */
export const snake = (v: unknown) => rename(v, (k) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`));
export const camel = <T = Record<string, unknown>>(v: unknown) => rename(v, (k) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())) as T;
