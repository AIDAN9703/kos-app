/**
 * A field of the page, brought into view with the cursor in it. A hidden control (Upload image's
 * file input) brings its label.
 */
export function focusField(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  (el.closest("label") ?? el).scrollIntoView({ block: "center" });
  el.focus({ preventScroll: true });
}
