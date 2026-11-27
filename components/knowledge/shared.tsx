"use client";

import { FileText, Globe, Link2, Type, type LucideIcon } from "lucide-react";
import type { KnowledgeSource, SourceKind } from "@/lib/knowledge/types";

/** What the list endpoint returns: sources without their pasted text, plus live progress. */
export type SourceRow = Omit<KnowledgeSource, "text"> & { hasText: boolean; progress?: string };

export const KIND: Record<SourceKind, { label: string; icon: LucideIcon; blurb: string }> = {
  website: { label: "Website", icon: Globe, blurb: "Reads your site, following its links" },
  page: { label: "Page", icon: Link2, blurb: "One web page" },
  pdf: { label: "PDF", icon: FileText, blurb: "Price lists, guides, FAQs" },
  text: { label: "Text", icon: Type, blurb: "Paste anything" },
};

/** "1 passage", "3 passages". */
export const count = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

export const LANGUAGE_NAME: Record<string, string> = { en: "English", ar: "Arabic", zh: "Chinese", ja: "Japanese", th: "Thai", es: "Spanish", fr: "French", de: "German" };

/** Uploads a PDF as a new source, or re-imports an existing PDF source when `id` is given. */
export async function uploadPdf(file: File, id?: string): Promise<void> {
  const form = new FormData();
  form.set("file", file);
  if (id) form.set("id", id);
  const res = await fetch("/api/knowledge/upload", { method: "POST", body: form });
  if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error ?? "Upload failed.");
}
