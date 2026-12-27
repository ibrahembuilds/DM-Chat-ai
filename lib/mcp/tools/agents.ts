import { z } from "zod";
import { POST as coach } from "@/app/api/agents/[id]/coach/route";
import { POST as tryAgent } from "@/app/api/agents/[id]/try/route";
import { DELETE as deleteAgent, GET as getAgents, POST as postAgent } from "@/app/api/agents/route";
import { ROLE_TEMPLATES } from "../../agents/templates";
import type { AgentResult } from "../../ai/run-agent";
import { readDb } from "../../store";
import type { Agent, AgentRole } from "../../types";
import { call, find, tool, type Tool } from "./kit";

const agentId = z.string().min(1).describe("From list_agents");

export const agentTools: Tool[] = [
  tool({
    name: "list_agents",
    title: "List AI agents",
    kind: "read",
    description: "The AI agents that answer customers, with their full instructions, which AI model they use, how many chats they have, and whether they can answer real customers (live).",
    input: z.strictObject({}),
    run: async (_, ctx) => ({ agents: await call(ctx, getAgents), channelAgents: readDb().settings.channelAgents }),
  }),
  tool({
    name: "save_agent",
    title: "Create or change an AI agent",
    kind: "write",
    description:
      "Without an id it creates an agent (starting from the role's template), with an id it changes that one. Send only what should change. Changes apply to the next customer message, so try it with try_agent. The answer includes the old values, so you can put them back. Which channel an agent answers is set with update_settings.",
    input: z.strictObject({
      id: z.string().optional(),
      name: z.string().trim().min(1).max(60).optional(),
      role: z.enum(Object.keys(ROLE_TEMPLATES) as [AgentRole, ...AgentRole[]]).optional().describe("setter qualifies leads and books calls, support answers questions, sales recommends and closes"),
      goal: z.string().max(1000).optional().describe("One sentence: what a good result is"),
      instructions: z.string().max(20_000).optional().describe("How it talks and the steps it follows. Replaces the old text"),
      knowledge: z.string().max(20_000).optional().describe("Facts only this agent needs. Shared facts belong in update_settings business_info"),
      link: z.string().max(2000).optional().describe("Booking, checkout or help link it may share"),
      tone: z.enum(["friendly", "professional", "playful"]).optional(),
      enabled: z.boolean().optional().describe("Off: its chats go to the owner"),
    }),
    async run(i, ctx) {
      const was = i.id ? structuredClone(find(readDb().agents, i.id, "agent", "list_agents")) : undefined;
      // A new agent uses the same AI as the others, so it can answer right away.
      const like = was ? undefined : readDb().agents.find((a) => a.providerId);
      const saved = await call<Agent>(ctx, postAgent, { body: { ...i, ...(like ? { providerId: like.providerId, model: like.model } : {}) } });
      // The old text goes along, so a rewrite can be undone.
      return { ...saved, ...(was ? { before: Object.fromEntries(Object.keys(i).filter((k) => k !== "id").map((k) => [k, was[k as keyof Agent]])) } : {}) };
    },
  }),
  tool({
    name: "delete_agent",
    title: "Delete an AI agent",
    kind: "delete",
    description: "Deletes an agent. Its chats stay, without an agent. To pause one instead, save it with enabled: false.",
    input: z.strictObject({ id: agentId }),
    async run({ id }, ctx) {
      const a = find(readDb().agents, id, "agent", "list_agents");
      await call(ctx, deleteAgent, { method: "DELETE", query: { id } });
      return { deleted: a.name };
    },
  }),
  tool({
    name: "try_agent",
    title: "Try an AI agent",
    kind: "read",
    description: "Shows how an agent would answer a made-up chat, and what it would do (change the stage, hand over, book). Nothing is saved, sent or booked. Uses the AI connected in Settings.",
    input: z.strictObject({
      agent_id: agentId,
      messages: z
        .array(z.strictObject({ from: z.enum(["customer", "agent"]), text: z.string().trim().min(1).max(2000) }))
        .min(1)
        .max(40)
        .describe("The chat so far, ending with the customer. To go on, add the agent's answer and the next message"),
    }),
    run: (i, ctx) => call<AgentResult>(ctx, tryAgent, { params: { id: i.agent_id }, body: { messages: i.messages } }),
  }),
  tool({
    name: "review_agent",
    title: "Review an AI agent's chats",
    kind: "read",
    description: "Reads an agent's recent chats and suggests how to improve its instructions. Changes nothing. Uses the AI connected in Settings and can take a minute.",
    input: z.strictObject({ agent_id: agentId }),
    run: (i, ctx) => call(ctx, coach, { params: { id: i.agent_id }, body: {} }),
  }),
];
