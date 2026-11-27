import { ImportError } from "@/lib/knowledge/extract";
import { startImport } from "@/lib/knowledge/import";
import { readKnowledge } from "@/lib/knowledge/store";

/** Re-import a website, page or pasted text. PDFs are re-imported by uploading them again. */
export async function POST(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const s = readKnowledge().sources.find((x) => x.id === id);
  if (!s) return Response.json({ error: "Source not found." }, { status: 404 });
  if (s.kind === "pdf") return Response.json({ error: "Upload the PDF again to re-import it." }, { status: 400 });
  try {
    startImport(id).catch(() => {});
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ error: err instanceof ImportError ? err.message : "Couldn't re-import." }, { status: 409 });
  }
}
