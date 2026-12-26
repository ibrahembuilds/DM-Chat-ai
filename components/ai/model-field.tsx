"use client";

import { ChevronDown, LoaderCircle } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Input, cx } from "@/components/ui";
import type { ModelInfo } from "@/lib/ai/connect";
import { api } from "@/lib/client";

// Loaded once per provider and visit. The list comes straight from the provider, for this key.
const loaded = new Map<string, ModelInfo[]>();

/** Models this provider's key can use. Falls back to our suggestions when the provider can't be reached. */
export function useModels(providerId: string | null | undefined, suggestions: string[]) {
  const [, redraw] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!providerId || loaded.has(providerId)) return;
    let alive = true;
    api<{ models: ModelInfo[] }>(`/api/providers/models?id=${providerId}`).then(
      (r) => {
        loaded.set(providerId, r.models);
        if (alive) redraw((n) => n + 1);
      },
      () => alive && setFailed(providerId),
    );
    return () => {
      alive = false;
    };
  }, [providerId]);
  const live = providerId ? loaded.get(providerId) : undefined;
  return { models: live?.length ? live : suggestions.map((id) => ({ id, name: id })), loading: Boolean(providerId) && !live && failed !== providerId };
}
/** After connecting we already have the list, and a new key can see other models. */
export const rememberModels = (providerId: string, models: ModelInfo[]) => void loaded.set(providerId, models);

type Props = {
  id: string;
  /** For screen readers, when there's no visible label for this id. */
  label?: string;
  value: string;
  onChange: (v: string) => void;
  models: ModelInfo[];
  loading?: boolean;
  disabled?: boolean;
};

/** Search the list or type any model ID. */
export function ModelField({ id, label, value, onChange, models, loading, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null); // null: show everything until they type
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();
  const words = (query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const shown = models.filter((m) => words.every((w) => `${m.id} ${m.name}`.toLowerCase().includes(w))).slice(0, 60);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [open, at, listId]);

  function pick(m: ModelInfo) {
    onChange(m.id);
    setQuery(null);
    setOpen(false);
  }

  return (
    <div ref={box} className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <Input
        id={id}
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && shown[at] ? `${listId}-${at}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        className="pr-9"
        value={value}
        disabled={disabled}
        placeholder={disabled ? "—" : "Search or type a model ID"}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setQuery(e.target.value);
          setAt(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!open) return setOpen(true);
            setAt((i) => Math.max(0, Math.min(shown.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
          } else if (e.key === "Enter" && open && shown[at]) {
            e.preventDefault();
            pick(shown[at]);
          } else if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      <span className="pointer-events-none absolute top-2.5 right-3 text-faint">{loading ? <LoaderCircle size={15} className="animate-spin" /> : <ChevronDown size={15} />}</span>
      {open && !disabled && shown.length > 0 && (
        <ul id={listId} role="listbox" className="absolute top-10 right-0 left-0 z-20 max-h-64 overflow-auto rounded-xl border border-line bg-bg p-1 shadow-soft">
          {shown.map((m, i) => (
            <li
              key={m.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={m.id === value}
              onPointerDown={(e) => {
                e.preventDefault();
                pick(m);
              }}
              onPointerMove={() => setAt(i)}
              className={cx("cursor-pointer rounded-lg px-2.5 py-1.5", i === at && "bg-hover")}
            >
              <span className={cx("block truncate text-[13px]", m.id === value && "font-medium")}>{m.name}</span>
              {m.name !== m.id && <span className="block truncate font-mono text-[11px] text-faint">{m.id}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
