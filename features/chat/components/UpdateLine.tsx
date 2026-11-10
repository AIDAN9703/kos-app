/**
 * One of the trip's updates in its thread ("Booking confirmed", "Payment
 * received: $519.95"), set apart from the people's messages as a centred
 * grey line: the update in ink, then its time. No pill.
 */
export function UpdateLine({ body, time }: { body: string; time: string }) {
  return (
    <li className="text-center text-meta text-muted-foreground">
      <span className="font-semibold text-foreground">{body}</span> · {time}
    </li>
  );
}
