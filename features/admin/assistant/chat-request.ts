import type { UIMessage } from "ai";
import { z } from "zod";
import { bytesIn, CONVERSATION_MAX_BYTES, MESSAGES_MAX, QUESTION_MAX } from "./conversation";

const words = z.string().regex(/\S/);
const toolPart = z.object({
  type: z.templateLiteral(["tool-", z.string().min(1)]),
  toolCallId: z.string().min(1),
  input: z.unknown().transform((input) => input ?? {}),
});

const question = z.object({
  role: z.literal("user"),
  parts: z.tuple([z.object({ type: z.literal("text"), text: words })]),
});

/** What an answer may hold: words, and tools that finished. */
const answerPart = z.union([
  z.object({ type: z.literal("step-start") }),
  z.object({ type: z.literal("text"), text: words }),
  toolPart.extend({
    state: z.literal("output-available"),
    output: z.unknown().transform((output) => output ?? null),
  }),
  toolPart.extend({ state: z.literal("output-error"), errorText: z.string() }),
]);

const answer = z.object({
  role: z.literal("assistant"),
  // Anything else in it is left out. Thinking most of all: Claude takes it back only with every
  // message before it unchanged, and older turns are cut.
  parts: z.array(z.unknown()).transform((parts) =>
    parts.flatMap((part) => {
      const read = answerPart.safeParse(part);
      return read.success ? [read.data] : [];
    })
  ),
});

const conversation = z.object({
  messages: z
    .array(z.discriminatedUnion("role", [question, answer]))
    .refine((all) => all[0]?.role === "user" && all.at(-1)?.role === "user"),
});

type Read =
  | { ok: true; messages: Omit<UIMessage, "id">[] }
  | { ok: false; status: 400 | 413; words: string };

const refuse = (status: 400 | 413, why: string): Read => ({ ok: false, status, words: why });
const TOO_LONG = "This chat is too long. Start a new chat.";

/** The conversation a browser sent, or why it's refused. */
export function readConversation(body: string): Read {
  if (bytesIn(body) > CONVERSATION_MAX_BYTES) return refuse(413, TOO_LONG);
  let sent: unknown;
  try {
    sent = JSON.parse(body);
  } catch {
    sent = null;
  }
  const read = conversation.safeParse(sent);
  if (!read.success) return refuse(400, "This message couldn't be read. Start a new chat.");
  const { messages } = read.data;
  if (messages.length > MESSAGES_MAX) return refuse(413, TOO_LONG);
  if (messages.some((m) => m.role === "user" && m.parts[0].text.length > QUESTION_MAX)) {
    return refuse(
      400,
      `Keep each message under ${QUESTION_MAX.toLocaleString("en-US")} characters.`
    );
  }
  return { ok: true, messages };
}
