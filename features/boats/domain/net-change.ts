/**
 * One rate an owner changed from their portal, as the team's notice words it.
 * No amounts: team alerts carry none (Luke's rule), and the boat's rates show
 * the nets and prices to who may see them. Pure.
 */
export interface NetChangeFacts {
  /** A length the boat had no rate for. */
  added: boolean;
  netBefore: number | null;
  guestBefore: number | null;
  guestAfter: number;
  /** Staff set this guest price by hand, so the new net didn't move it. */
  guestKept: boolean;
}

/** "Net changed · guest price moved with the net", "New rate · guest price from the net". */
export function netChangeWords(c: NetChangeFacts): string {
  const net = c.added ? "New rate" : c.netBefore === null ? "Net set" : "Net changed";
  const guest = c.guestKept
    ? "guest price kept (set by staff): check the margin"
    : c.guestBefore === null
      ? "guest price from the net"
      : c.guestBefore === c.guestAfter
        ? "guest price unchanged"
        : "guest price moved with the net";
  return `${net} · ${guest}`;
}
