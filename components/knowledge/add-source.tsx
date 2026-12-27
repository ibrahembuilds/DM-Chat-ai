"use client";

import { Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button, Field, Input, Textarea, cx } from "@/components/ui";
import { api, errorText } from "@/lib/client";
import type { SourceKind } from "@/lib/knowledge/types";
import { KIND, uploadPdf } from "./shared";

/** "Add source": four tiles (Website / Page / PDF / Text) and the form for the chosen one. */
export function AddSource({ onAdded, onClose }: { onAdded: () => void; onClose: () => void }) {
  const [kind, setKind] = useState<SourceKind>("website");
  const [url, setUrl] = useState("");
  const [maxPages, setMaxPages] = useState(50);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      if (kind === "pdf") {
        if (!file) throw new Error("Choose a PDF file.");
        await uploadPdf(file);
      } else {
        await api("/api/knowledge", { method: "POST", json: { kind, url, title, text, maxPages } });
      }
      onAdded();
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={add} className="rise rounded-xl border border-line-strong bg-bg p-5">
      <div className="mb-4 flex items-center justify-between">
        <p className="font-medium">Add to your knowledge library</p>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1 text-muted hover:bg-hover">
          <X size={16} />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(Object.keys(KIND) as SourceKind[]).map((k) => {
          const K = KIND[k];
          return (
            <button
              type="button"
              key={k}
              aria-pressed={kind === k}
              onClick={() => (setKind(k), setProblem(null))}
              className={cx("rounded-lg border p-3 text-left transition", kind === k ? "border-text bg-hover" : "border-line hover:border-line-strong")}
            >
              <K.icon size={18} />
              <span className="mt-2 block text-[13px] font-medium">{K.label}</span>
              <span className="block text-xs text-muted">{K.blurb}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-5 space-y-4">
        {(kind === "website" || kind === "page") && (
          <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
            <Field label={kind === "website" ? "Your website" : "Page address"} htmlFor="k-url" hint={kind === "website" ? "We read pages on this site only, and follow its robots.txt." : undefined}>
              <Input id="k-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://yourbusiness.com" />
            </Field>
            {kind === "website" && (
              <Field label="Max pages" htmlFor="k-max" hint="Up to 200">
                <Input id="k-max" type="number" min={1} max={200} value={maxPages} onChange={(e) => setMaxPages(Math.min(200, Math.max(1, Number(e.target.value) || 1)))} />
              </Field>
            )}
          </div>
        )}
        {kind === "pdf" && (
          <div>
            <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-line-strong px-6 py-8 text-[13px] text-muted hover:border-text hover:text-text"
            >
              <Upload size={20} />
              {file ? <span className="font-medium text-text">{file.name}</span> : "Choose a PDF (up to 20 MB)"}
            </button>
          </div>
        )}
        {kind === "text" && (
          <>
            <Field label="Title" htmlFor="k-title">
              <Input id="k-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Shipping & returns" />
            </Field>
            <Field label="Text" htmlFor="k-text" hint="Paste FAQs, policies, product details… Headings (## Title) help split it into good passages.">
              <Textarea id="k-text" rows={8} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          </>
        )}
        {problem && <p className="text-[13px] text-danger">{problem}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Adding…" : `Add ${kind === "pdf" ? "PDF" : KIND[kind].label.toLowerCase()}`}
          </Button>
        </div>
      </div>
    </form>
  );
}
