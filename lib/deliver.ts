import { deliverToMeta } from "./channels/deliver";
import { deliverEmailReplies } from "./email/inbox";
import type { Conversation, Db } from "./types";

/**
 * Sends everything in a chat that hasn't gone out yet, on whatever channel it's on. Call it after adding messages
 * to a chat. Website chats need nothing (the visitor's page picks new messages up), and tests are never sent.
 */
export async function deliverReplies(db: Db, convo: Conversation) {
  if (convo.channel === "email") await deliverEmailReplies(db, convo);
  else await deliverToMeta(db, convo);
}
