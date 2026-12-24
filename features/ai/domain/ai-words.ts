import type { AiFailure } from "../ask-claude";

type NoAnswer = AiFailure | "LIMIT" | "NOT_SET_UP";

const WORDS: Record<"Idea Studio" | "KOS Agent", Record<NoAnswer, string>> = {
  "Idea Studio": {
    REFUSED: "This request was declined. Change the wording and try again.",
    CUT_OFF: "The answer couldn't be used. Try again.",
    UNUSABLE: "The answer couldn't be used. Try again.",
    TIMED_OUT: "Idea Studio took too long to answer. Try again.",
    BUSY: "Idea Studio is busy. Try again in a few minutes.",
    FAILED: "Idea Studio isn't available right now.",
    LIMIT: "Today's limit has been reached. It resets at midnight ET.",
    NOT_SET_UP: "Idea Studio isn't set up yet.",
  },
  "KOS Agent": {
    REFUSED: "KOS Agent can't help with that request.",
    // Under the part that did arrive.
    CUT_OFF: "This answer was cut short.",
    UNUSABLE: "KOS Agent couldn't finish this answer. Try again.",
    TIMED_OUT: "KOS Agent took too long to answer. Try again.",
    BUSY: "KOS Agent is busy. Try again in a few minutes.",
    FAILED: "KOS Agent isn't available right now.",
    LIMIT: "Today's limit has been reached. It resets at midnight ET.",
    NOT_SET_UP: "KOS Agent isn't set up yet.",
  },
};

/** Why there's no answer, or only part of one. The limit may be the person's or the company's. */
export const aiFailureWords = (outcome: NoAnswer, what: keyof typeof WORDS): string =>
  WORDS[what][outcome];
