/**
 * A gap someone has to fill before the words go out: "[add the boat's name]", as the starters and
 * the ideas leave it. One with "(" right after it is a link.
 */
const PLACEHOLDER = /\[add [^\]\n]+\](?!\()/gi;

/** What to say of each one in these words, in order. Empty when nothing is missing. */
export const placeholderProblems = (words: string): string[] =>
  (words.match(PLACEHOLDER) ?? []).map((gap) => `Replace the placeholder ${gap}.`);
