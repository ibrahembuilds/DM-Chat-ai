import crypto from "node:crypto";
import type { ChannelsConfig } from "../types";

/** Nothing connected yet, with a random token for Meta to check the webhook address with. */
export const defaultChannels = (): ChannelsConfig => ({
  verifyToken: crypto.randomBytes(12).toString("hex"),
  instagram: null,
  messenger: null,
  whatsapp: null,
});
