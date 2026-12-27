import { agentTools } from "./agents";
import { automationTools } from "./automations";
import { bookingTools } from "./bookings";
import { chatTools } from "./chats";
import { contactTools } from "./contacts";
import { emailTools } from "./email";
import { knowledgeTools } from "./knowledge";
import type { Tool } from "./kit";
import { overviewTools } from "./overview";
import { settingsTools } from "./settings";

/** Everything Claude, ChatGPT and other agents can do here. */
export const TOOLS: Tool[] = [...overviewTools, ...chatTools, ...contactTools, ...agentTools, ...automationTools, ...knowledgeTools, ...bookingTools, ...emailTools, ...settingsTools];
