import { autoLayout, newStep } from "./flows";
import type { Automation, FlowEdge, Step, StepType, Trigger } from "./types";

// Ready-made automations for the "Start from a template" gallery. Each is complete: change the words and switch it on.
// They follow Meta's rules: after a comment, one message that ends in a question; follow-ups within 24 hours.

export interface Template {
  id: string;
  name: string;
  blurb: string;
  build: () => Omit<Automation, "id" | "fired">;
}

const rid = () => Math.random().toString(36).slice(2, 10);
type Of<T extends StepType> = Extract<Step, { type: T }>;
const step = <T extends StepType>(type: T, patch: Partial<Of<T>> = {}) => ({ ...newStep(type), ...patch }) as Of<T>;
const options = (...labels: string[]) => labels.map((label) => ({ id: rid(), label }));

/** `links`: [from, to] or [from, output, to]. "trigger" is the start. */
function flow(name: string, trigger: Trigger, keywords: string[], steps: Step[], links: ([string, string] | [string, string, string])[]): Omit<Automation, "id" | "fired"> {
  const edges: FlowEdge[] = links.map((l) => ({ id: rid(), from: l[0], handle: l.length === 3 ? l[1] : "out", to: l.length === 3 ? l[2] : l[1] }));
  return { name, enabled: false, trigger, keywords, steps, edges, layout: autoLayout({ steps, edges }) };
}

export const TEMPLATES: Template[] = [
  {
    id: "comment-link",
    name: "Comment to get the link",
    blurb: "Someone comments LINK. They get a DM, tap a button, and receive your link. Nudges them once if they go quiet.",
    build: () => {
      const ask = step("choice", { question: "Hey! Thanks for the comment 🙌 Want me to send you the link?", options: options("Yes, send it") });
      const link = step("message", { text: "Here you go, {first name}:", link: "https://example.com" });
      const tag = step("tag", { tag: "lead" });
      const wait = step("wait", { amount: 4, unit: "hours" });
      const nudge = step("message", { text: "Did you get a chance to look? Happy to answer any questions 😊" });
      return flow("Comment LINK → send the link", "comment", ["link"], [ask, link, tag, wait, nudge], [
        ["trigger", ask.id],
        [ask.id, ask.options[0].id, link.id],
        [ask.id, "other", link.id],
        [link.id, tag.id],
        [tag.id, wait.id],
        [wait.id, nudge.id],
      ]);
    },
  },
  {
    id: "qualify",
    name: "Qualify a lead, then offer a call",
    blurb: "Asks what they need and for their email, then offers free times from your calendar.",
    build: () => {
      const goal = step("choice", { question: "Great to hear from you! What do you need help with?", options: options("Getting started", "Something specific", "Just looking"), field: "goal" });
      const email = step("ask", { question: "Got it! What's your best email, so I can send you the details?", field: "email" });
      const stage = step("stage", { stage: "qualified" });
      const book = step("book");
      const looking = step("agent", { replyNow: true });
      const rest = step("agent", { replyNow: true });
      return flow("Qualify, then book a call", "dm", ["info", "help", "interested"], [goal, email, stage, book, looking, rest], [
        ["trigger", goal.id],
        [goal.id, goal.options[0].id, email.id],
        [goal.id, goal.options[1].id, email.id],
        [goal.id, goal.options[2].id, looking.id],
        [goal.id, "other", looking.id],
        [email.id, stage.id],
        [stage.id, book.id],
        [book.id, "other", rest.id],
      ]);
    },
  },
  {
    id: "price",
    name: "Answer “how much?”",
    blurb: "Gives the price right away, then your agent takes over the questions.",
    build: () => {
      const price = step("message", { text: "Thanks for asking, {first name}! It's $___ and includes ___." });
      const tag = step("tag", { tag: "asked price" });
      const agent = step("agent");
      return flow("Price question", "dm", ["price", "cost", "how much"], [price, tag, agent], [
        ["trigger", price.id],
        [price.id, tag.id],
        [tag.id, agent.id],
      ]);
    },
  },
  {
    id: "mention",
    name: "Thank people for story mentions",
    blurb: "Someone tags you in their story. They get a thank-you with a gift code, and the tag “fan”.",
    build: () => {
      const thanks = step("message", { text: "Thank you so much for the mention! 💛 Here's a gift code for your next order: ___" });
      const tag = step("tag", { tag: "fan" });
      return flow("Story mention → thank you", "mention", [], [thanks, tag], [
        ["trigger", thanks.id],
        [thanks.id, tag.id],
      ]);
    },
  },
  {
    id: "menu",
    name: "Menu: sales, support or a person",
    blurb: "Greets people with buttons and sends each one to the right place.",
    build: () => {
      const menu = step("choice", { question: "Hi {first name}! How can we help?", options: options("Buy something", "Help with an order", "Talk to a person") });
      const sales = step("agent", { replyNow: true });
      const support = step("ask", { question: "Sure! What's your order number, and what's going on?", field: "order" });
      const human = step("human");
      const human2 = step("human");
      return flow("Welcome menu", "dm", ["hi", "hello", "menu"], [menu, sales, support, human, human2], [
        ["trigger", menu.id],
        [menu.id, menu.options[0].id, sales.id],
        [menu.id, menu.options[1].id, support.id],
        [menu.id, menu.options[2].id, human.id],
        [menu.id, "other", sales.id],
        [support.id, human2.id],
      ]);
    },
  },
];
