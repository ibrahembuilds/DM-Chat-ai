import { connection } from "next/server";
import { ImportError } from "@/lib/knowledge/extract";
import { agentIdsOf, createSource, deleteSource, importProgress, startImport } from "@/lib/knowledge/import";
import { readKnowledge, runningImports, updateKnowledge } from "@/lib/knowledge/store";
import type { KnowledgeSource } from "@/lib/knowledge/types";
import { cachedJson, invalidJson, readJson } from "@/lib/http";

const list = () => readKnowledge().sources.map(({ text, ...s }) => ({ ...s, hasText: Boolean(text), progress: importProgress.get(s.id) }));

export async function GET(req: Request) {
  await connection();
  // Progress lives in memory, so skip the 304 shortcut while anything is importing.
  return runningImports.size ? Response.json(list()) : cachedJson(req, list);
}

/** Create a source (no id) and start importing it, or update one: title, who may use it, pasted text. */
export async function POST(req: Request) {
  const body = await readJson<Partial<KnowledgeSource> & { id?: string }>(req);
  if (!body) return invalidJson();
  try {
    if (body.id) {
      let reimport = false;
      const saved = updateKnowledge((k) => {
        const s = k.sources.find((x) => x.id === body.id);
        if (!s) throw new ImportError("Source not found.");
        if (body.title?.trim()) s.title = body.title.trim();
        if (body.agentIds !== undefined) s.agentIds = agentIdsOf(body.agentIds);
        if (s.kind === "text" && typeof body.text === "string" && body.text !== s.text) {
          if (!body.text.trim()) throw new ImportError("Paste some text first.");
          s.text = body.text;
          reimport = true;
        }
        return s;
      });
      if (reimport) startImport(saved.id).catch(() => {});
      return Response.json(saved);
    }
    if (body.kind === "pdf") throw new ImportError("Upload PDFs with the upload button.");
    const source = createSource({ kind: body.kind ?? "text", url: body.url?.trim(), title: body.title, text: body.text, maxPages: body.maxPages, agentIds: body.agentIds });
    startImport(source.id).catch(() => {});
    return Response.json(source);
  } catch (err) {
    return Response.json({ error: err instanceof ImportError ? err.message : "Couldn't save that source." }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (id) deleteSource(id);
  return Response.json({ ok: true });
}
