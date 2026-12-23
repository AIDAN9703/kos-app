/**
 * A field of the page, brought into view with the cursor in it. A hidden control (an offer's
 * radio button) brings its row.
 */
export function focusField(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  (el.closest("label") ?? el).scrollIntoView({ block: "center" });
  el.focus({ preventScroll: true });
}
