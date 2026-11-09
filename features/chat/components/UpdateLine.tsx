/**
 * One of the trip's updates in its thread ("Booking confirmed", "Payment
 * received: $519.95"), set apart from the people's messages: a quiet
 * outlined pill across the middle, the update in bold, then its time.
 */
export function UpdateLine({ body, time }: { body: string; time: string }) {
  return (
    <li className="mx-auto max-w-sm rounded-full border border-border bg-background px-3.5 py-1.5 text-center text-xs text-muted-foreground">
      <span className="font-semibold text-foreground">{body}</span> · {time}
    </li>
  );
}
