/** The title over the ideas, where the keyboard goes when the idea it was on is gone. */
export const IDEAS_TITLE_ID = "ideas-title";
export const ideaTitleId = (id: string): string => `idea-${id}`;

/** Puts the keyboard on an idea's title, or on the ideas' own once it's gone. */
export function focusIdea(id: string): void {
  const title = document.getElementById(ideaTitleId(id)) ?? document.getElementById(IDEAS_TITLE_ID);
  title?.focus({ preventScroll: true });
}

/** The same once the button that had the keyboard is gone. Someone who has moved on keeps it. */
export function refocusIdea(id: string): void {
  if (document.activeElement === document.body) focusIdea(id);
}

/**
 * Brings the first new idea into view with the keyboard on it. Someone who has gone on to another
 * field, or opened something, isn't pulled away from it.
 */
export function revealIdea(id: string): void {
  if (document.activeElement?.closest("input, textarea, [role=dialog]")) return;
  showIdea(id);
}

/** Scrolls to an idea, with the keyboard on it. */
export function showIdea(id: string): void {
  document.getElementById(ideaTitleId(id))?.closest("article")?.scrollIntoView({ block: "start" });
  focusIdea(id);
}
