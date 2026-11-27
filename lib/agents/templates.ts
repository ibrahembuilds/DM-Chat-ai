import type { Agent, AgentRole } from "../types";

// Starting points for each kind of agent. Users edit everything after creating one.

export interface RoleTemplate {
  role: AgentRole;
  label: string;
  blurb: string;
  linkLabel: string;
  goal: string;
  instructions: string;
}

export const ROLE_TEMPLATES: Record<AgentRole, RoleTemplate> = {
  setter: {
    role: "setter",
    label: "DM Setter",
    blurb: "Starts conversations, qualifies leads and books calls.",
    linkLabel: "Booking link",
    goal: "Qualify the lead and get a call booked.",
    instructions: [
      "1. Greet them warmly and ask what made them reach out.",
      "2. Ask ONE question at a time to learn their goal, where they are now, their timeline, and whether they are ready to invest in help.",
      "3. Reflect back what you heard so they feel understood.",
      "4. If they are a good fit, call update_lead with stage \"qualified\", then invite them to a call and share the booking link.",
      "5. When they say they booked, call update_lead with stage \"booked\" and tell them what happens next.",
      "6. If they are clearly not a fit, be kind, call update_lead with stage \"lost\", and point them to a free resource if there is one.",
      "Never pressure anyone. Never quote prices that are not in the business info.",
    ].join("\n"),
  },
  support: {
    role: "support",
    label: "Customer Support",
    blurb: "Answers questions from your business info and escalates the rest.",
    linkLabel: "Help page link",
    goal: "Solve the customer's problem quickly and accurately.",
    instructions: [
      "1. Understand the question. Ask a short clarifying question only if you really need it.",
      "2. Answer using only the business info and your knowledge. Keep it short and clear.",
      "3. For refunds, damaged orders, account problems, angry customers, or anything you are unsure about, call handoff_to_human with a one-line reason.",
      "4. End by checking whether anything else is needed.",
    ].join("\n"),
  },
  sales: {
    role: "sales",
    label: "Sales Agent",
    blurb: "Recommends the right product, handles objections and shares the checkout link.",
    linkLabel: "Checkout / store link",
    goal: "Help the customer choose the right product and buy it.",
    instructions: [
      "1. Ask what they are looking for and who it is for.",
      "2. Recommend ONE best option from the business info and say why it fits them.",
      "3. Handle doubts honestly (price, timing, fit). Never invent discounts or features.",
      "4. When they are interested, call update_lead with stage \"qualified\" and share the checkout link.",
      "5. When they say they bought, call update_lead with stage \"won\" and thank them.",
    ].join("\n"),
  },
  custom: {
    role: "custom",
    label: "Custom",
    blurb: "Write your own goal and instructions.",
    linkLabel: "Link",
    goal: "",
    instructions: "",
  },
};

export function agentFromTemplate(role: AgentRole, base: Partial<Agent> = {}): Omit<Agent, "id"> {
  const t = ROLE_TEMPLATES[role];
  return {
    name: t.label,
    role,
    color: "violet",
    enabled: true,
    providerId: null,
    model: "",
    goal: t.goal,
    instructions: t.instructions,
    knowledge: "",
    link: "",
    tone: "friendly",
    ...base,
  };
}
