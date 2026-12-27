import { z } from "zod";
import { GET as getChunks } from "@/app/api/knowledge/[id]/chunks/route";
import { POST as reimport } from "@/app/api/knowledge/reimport/route";
import { DELETE as deleteSource, GET as getSources, POST as postSource } from "@/app/api/knowledge/route";
import { GET as search } from "@/app/api/knowledge/search/route";
import { readKnowledge } from "../../knowledge/store";
import type { KnowledgeSource } from "../../knowledge/types";
import { KNOWLEDGE_LIMITS } from "../../knowledge/types";
import { readDb } from "../../store";
import { call, find, page, tool, type Tool } from "./kit";

const id = z.string().min(1).describe("From list_knowledge");
const agents = z.union([z.literal("all"), z.array(z.string()).max(50)]);
const source = (key: string) => find(readKnowledge().sources, key, "source", "list_knowledge");
const checkAgents = (v: "all" | string[] | undefined) => Array.isArray(v) && v.forEach((a) => find(readDb().agents, a, "agent", "list_agents"));
// The full text can be very long. read_knowledge gives it in parts.
const show = ({ text, ...s }: KnowledgeSource) => ({ ...s, ...(text ? { characters: text.length } : {}) });

export const knowledgeTools: Tool[] = [
  tool({
    name: "list_knowledge",
    title: "List the knowledge library",
    kind: "read",
    description: "What agents can look things up in: websites, pages, PDFs and texts, with their import status and which agents may use each.",
    input: z.strictObject({}),
    run: async (_, ctx) => ({ sources: await call(ctx, getSources) }),
  }),
  tool({
    name: "search_knowledge",
    title: "Search the knowledge library",
    kind: "read",
    description: "The passages an agent would find for a customer's question. Shows whether the library can answer it.",
    input: z.strictObject({ question: z.string().trim().min(1).max(500), agent_id: z.string().optional().describe("Only what this agent may use") }),
    run: (i, ctx) => call(ctx, search, { query: { q: i.question, ...(i.agent_id ? { agentId: i.agent_id } : {}) } }),
  }),
  tool({
    name: "read_knowledge",
    title: "Read a source in the library",
    kind: "read",
    description: "The text of one source, passage by passage, as agents see it.",
    input: z.strictObject({ id, limit: z.number().int().min(1).max(50).default(15), offset: z.number().int().min(0).default(0) }),
    async run(i, ctx) {
      const s = source(i.id);
      return { source: show(s), ...page(await call<object[]>(ctx, getChunks, { params: { id: s.id } }), i) };
    },
  }),
  tool({
    name: "add_knowledge",
    title: "Add to the knowledge library",
    kind: "write",
    description: `Adds a text, one web page, or a whole website (up to ${KNOWLEDGE_LIMITS.maxPages} pages). Websites are read in the background: check list_knowledge until status is "ready". PDFs are uploaded in the app.`,
    input: z.strictObject({
      kind: z.enum(["text", "page", "website"]),
      title: z.string().trim().max(200).optional(),
      text: z.string().max(500_000).optional().describe("text: the content. Headings help agents find the right part"),
      url: z.url({ protocol: /^https?$/ }).optional().describe("page, website: the address"),
      max_pages: z.number().int().min(1).max(KNOWLEDGE_LIMITS.maxPages).optional().describe(`website: how many pages at most. Usually ${KNOWLEDGE_LIMITS.defaultPages}`),
      agents: agents.default("all").describe('"all", or the ids of the agents that may use it'),
    }),
    async run(i, ctx) {
      checkAgents(i.agents);
      return show(await call<KnowledgeSource>(ctx, postSource, { body: { kind: i.kind, title: i.title, text: i.text, url: i.url, maxPages: i.max_pages, agentIds: i.agents } }));
    },
  }),
  tool({
    name: "update_knowledge",
    title: "Change a source in the library",
    kind: "write",
    description: "Changes a source's title, who may use it, or the text of a pasted text. With refresh, a page or website is read again.",
    input: z.strictObject({
      id,
      title: z.string().trim().min(1).max(200).optional(),
      text: z.string().min(1).max(500_000).optional().describe("Only for sources of kind text. Replaces all of it"),
      agents: agents.optional(),
      refresh: z.boolean().optional().describe("Read the page or website again now"),
    }),
    async run(i, ctx) {
      source(i.id);
      checkAgents(i.agents);
      if (i.title !== undefined || i.text !== undefined || i.agents !== undefined) await call(ctx, postSource, { body: { id: i.id, title: i.title, text: i.text, agentIds: i.agents } });
      if (i.refresh) await call(ctx, reimport, { method: "POST", query: { id: i.id } });
      return show(source(i.id));
    },
  }),
  tool({
    name: "delete_knowledge",
    title: "Delete a source from the library",
    kind: "delete",
    description: "Deletes a source. Agents can't use it anymore.",
    input: z.strictObject({ id }),
    async run(i, ctx) {
      const s = source(i.id);
      await call(ctx, deleteSource, { method: "DELETE", query: { id: s.id } });
      return { deleted: s.title };
    },
  }),
];
