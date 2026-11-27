import crypto from "node:crypto";
import type { EmailBlock, EmailConfig, EmailTemplate } from "../types";

const rid = () => Math.random().toString(36).slice(2, 10);

export const defaultEmail = (): EmailConfig => ({
  provider: "gmail",
  fromName: "",
  fromEmail: "",
  replyTo: "",
  address: "",
  tracking: true,
  dailyLimit: 400,
  resendKey: "",
  brevoKey: "",
  smtp: { host: "", port: 587, secure: false, user: "", pass: "" },
});

export const newSecret = () => crypto.randomBytes(32).toString("hex");

export function newBlock(type: EmailBlock["type"]): EmailBlock {
  const id = rid();
  switch (type) {
    case "heading":
      return { id, type, text: "A heading" };
    case "text":
      return { id, type, text: "Write your message here. Use {name} to greet people by name." };
    case "button":
      return { id, type, text: "Learn more", url: "https://" };
    case "image":
      return { id, type, url: "", alt: "" };
    case "divider":
      return { id, type };
  }
}

export function newTemplate(name = "New email"): EmailTemplate {
  return {
    id: rid(),
    name,
    subject: "Hi {name}!",
    preview: "",
    blocks: [newBlock("heading"), newBlock("text")],
    updatedAt: new Date().toISOString(),
  };
}

/** The sample template new installs start with. */
export function welcomeTemplate(business: string): EmailTemplate {
  return {
    id: rid(),
    name: "Welcome",
    subject: "Welcome to {business}, {name}!",
    preview: "Here's what happens next.",
    blocks: [
      { id: rid(), type: "heading", text: "Welcome, {name}! 👋" },
      { id: rid(), type: "text", text: `Thanks for getting in touch with ${business || "us"}. We'll help you get started.\n\nReply to this email any time. A real person reads every message.` },
      { id: rid(), type: "button", text: "Book a free call", url: "https://" },
    ],
    updatedAt: new Date().toISOString(),
  };
}
