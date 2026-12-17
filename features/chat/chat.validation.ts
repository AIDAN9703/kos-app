import { z } from "zod";

/** The longest message, in characters (the column's CHECK says the same). */
export const MESSAGE_MAX_LENGTH = 4000;

/** A message's words, trimmed: 1 to 4,000 characters. */
export const messageBodySchema = z
  .string()
  .trim()
  .min(1, "Write a message first.")
  .max(MESSAGE_MAX_LENGTH, "A message can be up to 4,000 characters.");

/** The side someone writes as: the page they're on (domain/chat-access.ts). */
const sideSchema = z.enum(["guest", "team"]);

/** Send: the browser makes the message's id, so its row on screen while sending is the saved one. */
export const sendMessageSchema = z.object({
  tripId: z.string().guid(),
  side: sideSchema,
  messageId: z.string().guid(),
  body: messageBodySchema,
});

export const markReadSchema = z.object({ tripId: z.string().guid(), side: sideSchema });

const inboxSchema = z.enum(["guest", "team", "assigned"]);

/**
 * A page's query sealed again (its renewal) or read again (its poll): who
 * the page was loaded for (a different session is refused) and which query
 * it holds.
 */
export const feedRequestSchema = z.object({
  userId: z.string().min(1),
  feed: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("thread"), tripId: z.string().guid(), side: sideSchema }),
    z.object({ kind: z.literal("inbox"), inbox: inboxSchema }),
    z.object({ kind: z.literal("unread"), inbox: inboxSchema }),
  ]),
});
