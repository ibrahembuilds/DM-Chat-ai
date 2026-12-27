"use client";

import { Plus, X } from "lucide-react";
import { useEffect } from "react";
import { TEMPLATES, type Template } from "@/lib/automation-templates";
import { TRIGGER_LABEL } from "@/lib/types";
import { NodeIcon } from "./node-icons";

const PREVIEWS = TEMPLATES.map((t) => ({ t, a: t.build() }));

/** "New automation": a blank canvas or a ready-made one. Templates start switched off. */
export function TemplatePicker({ onClose, onBlank, onPick }: { onClose: () => void; onBlank: () => void; onPick: (t: Template) => void }) {
  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);
  const tile = "flex flex-col rounded-xl border border-line p-4 text-left transition hover:border-text hover:shadow-soft";
  return (
    <div className="fixed inset-0 z-30 grid place-items-end bg-black/30 sm:place-items-center sm:p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="New automation" onClick={(e) => e.stopPropagation()} className="rise max-h-[85dvh] w-full max-w-3xl overflow-auto rounded-t-2xl border border-line bg-bg p-5 shadow-soft sm:rounded-2xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">New automation</h2>
            <p className="text-[13px] text-muted">Pick a starting point. Templates stay off until you switch them on.</p>
          </div>
          <button autoFocus onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-muted hover:bg-hover">
            <X size={16} />
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <button onClick={onBlank} className={tile}>
            <span className="grid h-[26px] w-[26px] place-items-center rounded-lg border border-dashed border-line-strong text-muted">
              <Plus size={15} />
            </span>
            <span className="mt-3 font-medium">Blank canvas</span>
            <span className="mt-0.5 text-[13px] text-muted">Start with one message and build from there.</span>
          </button>
          {PREVIEWS.map(({ t, a }) => (
            <button key={t.id} onClick={() => onPick(t)} className={tile}>
              <span className="flex gap-1">
                {(["trigger", ...new Set(a.steps.map((s) => s.type))] as const).map((type) => (
                  <NodeIcon key={type} type={type} size={26} />
                ))}
              </span>
              <span className="mt-3 font-medium">{t.name}</span>
              <span className="mt-0.5 text-[13px] text-muted">{t.blurb}</span>
              <span className="mt-2 text-xs text-faint">
                When someone {TRIGGER_LABEL[a.trigger]}
                {a.keywords.length ? ` with “${a.keywords.join("”, “")}”` : ""}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
