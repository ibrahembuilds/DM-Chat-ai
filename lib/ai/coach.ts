import { z } from "zod";
import type { Agent, Db } from "../types";
import { generateJson } from "./json";
import { languageModel } from "./providers";

// The coach reads an agent's recent chats and suggests concrete edits to its instructions or knowledge.
// Every suggestion is something the user can apply with one click.

export const SuggestionSchema = z.object({
  title: z.string().describe("Short headline, e.g. 'Add your refund policy'"),
  why: z.string().describe("One sentence pointing at what happened in the chats"),
  field: z.enum(["knowledge", "instructions"]),
  addText: z.string().describe("Exact text to append to that field"),
});
export type Suggestion = z.infer<typeof SuggestionSchema>;

const CoachSchema = z.object({
  summary: z.string().describe("Two sentences on how this agent is doing"),
  suggestions: z.array(SuggestionSchema).max(5),
});
export type CoachReport = z.infer<typeof CoachSchema> & { demo: boolean; chatsReviewed: number };

function transcripts(db: Db, agent: Agent) {
  return db.conversations
    .filter((c) => c.agentId === agent.id)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 12);
}

export async function coachAgent(db: Db, agent: Agent): Promise<CoachReport> {
  const chats = transcripts(db, agent);
  // "My own agent" can't review chats: then the builder's model does it, if there is one.
  const own = db.providers.find((p) => p.id === agent.providerId);
  const { providerId, model: builderModel } = db.settings.assistant;
  const provider = own?.kind === "webhook" ? db.providers.find((p) => p.id === providerId && p.kind !== "webhook") : own;
  const model = own?.kind === "webhook" ? builderModel : agent.model;
  if (!provider || !model) return demoCoach(agent, chats);

  const text = chats
    .map((c) => `--- Chat with ${c.customer} (stage: ${c.stage}, status: ${c.status})\n` + c.messages.map((m) => `${m.author}: ${m.text}`).join("\n"))
    .join("\n\n");

  const about = [
    `Agent: ${agent.name} (${agent.role}). Goal: ${agent.goal}`,
    `Current instructions:\n${agent.instructions}`,
    `Current knowledge:\n${agent.knowledge || "(empty)"}`,
    `Shared business info:\n${db.settings.businessInfo}`,
    `Recent chats:\n${text || "(no chats yet)"}`,
  ].join("\n\n");
  const output = await generateJson({
    model: languageModel(provider, model),
    schema: CoachSchema,
    instructions:
      "You coach AI agents that answer customer DMs for a small business. Review the chats and suggest at most 5 specific, high-impact edits. " +
      "Prefer adding missing facts to knowledge (questions it couldn't answer, handoffs) and fixing tone or process problems in instructions. " +
      "Only suggest facts the business clearly stated in the chats; otherwise write a placeholder like '[your answer here]'.",
    messages: [{ role: "user", content: about }],
  });
  return { ...output, demo: false, chatsReviewed: chats.length };
}

/** Without an API key: find questions that ended in a handoff and suggest answering them. */
function demoCoach(agent: Agent, chats: ReturnType<typeof transcripts>): CoachReport {
  const suggestions: Suggestion[] = [];
  for (const c of chats) {
    const i = c.messages.findIndex((m) => m.author === "system" && /handed/i.test(m.text));
    if (i < 0) continue;
    const question = [...c.messages.slice(0, i)].reverse().find((m) => m.author === "customer");
    if (!question) continue;
    suggestions.push({
      title: `Answer: “${question.text.length > 60 ? `${question.text.slice(0, 57).trimEnd()}…` : question.text}”`,
      why: `${agent.name} couldn't answer ${c.customer}, so the chat went to you.`,
      field: "knowledge",
      addText: `Q: ${question.text}\nA: [your answer here]`,
    });
  }
  if (!agent.link && agent.role !== "custom") {
    suggestions.push({
      title: "Add your link",
      why: "Agents convert better when they can share a link at the right moment.",
      field: "knowledge",
      addText: "Link to share: [your link here]",
    });
  }
  return {
    summary: `${agent.name} handled ${chats.length} recent chats. ${suggestions.length ? "Here's what would help most." : "Nothing obvious to fix right now."} Connect an AI provider for deeper coaching.`,
    suggestions: suggestions.slice(0, 5),
    demo: true,
    chatsReviewed: chats.length,
  };
}
