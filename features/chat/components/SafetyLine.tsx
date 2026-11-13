/**
 * The first line of every guest thread, even an empty one: keep the trip's
 * messages and payments on KOS Yachts. One plain sentence, in a weight
 * that's noticed, with no icon and no box.
 */
export function SafetyLine() {
  return (
    <li className="pb-2">
      <p className="text-meta font-semibold text-foreground">
        To protect your trip and your payment, keep messages and payments on KOS Yachts.
      </p>
    </li>
  );
}
