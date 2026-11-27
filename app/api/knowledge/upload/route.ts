import { ImportError } from "@/lib/knowledge/extract";
import { createSource, startImport } from "@/lib/knowledge/import";
import { readKnowledge } from "@/lib/knowledge/store";
import { KNOWLEDGE_LIMITS } from "@/lib/knowledge/types";

/** PDF upload (multipart: file, optional id to re-import, optional title, optional agentIds as JSON). */
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ImportError("Choose a PDF file.");
    if (file.size > KNOWLEDGE_LIMITS.pdfBytes) throw new ImportError("PDFs can be up to 20 MB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") throw new ImportError("That file isn't a PDF.");

    const id = form.get("id");
    if (typeof id === "string" && id) {
      if (!readKnowledge().sources.some((s) => s.id === id && s.kind === "pdf")) throw new ImportError("Source not found.");
      startImport(id, bytes).catch(() => {});
      return Response.json({ id });
    }
    const agentIds = form.get("agentIds");
    const title = form.get("title");
    const source = createSource({
      kind: "pdf",
      fileName: file.name,
      title: typeof title === "string" && title.trim() ? title : file.name.replace(/\.pdf$/i, ""),
      agentIds: typeof agentIds === "string" && agentIds ? JSON.parse(agentIds) : "all",
    });
    startImport(source.id, bytes).catch(() => {});
    return Response.json(source);
  } catch (err) {
    return Response.json({ error: err instanceof ImportError ? err.message : "Couldn't upload that file." }, { status: 400 });
  }
}
