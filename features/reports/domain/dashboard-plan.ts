/**
 * Which of the Dashboard's blocks a viewer gets (PORTALS 9.1), from what
 * their role holds and the Hide money switch. The page mounts only the
 * blocks listed here: a money block left out never calls its door, so no
 * money is read and none reaches the page. The doors still check the
 * permissions for themselves; this only decides what is asked. Pure.
 */

/** What the viewer may see on the Dashboard, and whether this browser hides money (getMoneyView). */
export interface MoneyView {
  /** Holds every trip and the economics (trip:view-all + trip:view-economics): the switch shows. */
  allowed: boolean;
  /** The switch is on (the cookie); always false when not allowed. */
  hidden: boolean;
  /** Amounts on the page: allowed and not hidden. */
  shown: boolean;
  /** Holds payout:view (Owner payouts). */
  payouts: boolean;
  /** Holds commission:view-all (Broker commissions). */
  commissions: boolean;
}

/** A block of the Dashboard below the period row; Upcoming trips is always there. */
export type DashboardBlock =
  | "cash"
  | "ownerPayouts"
  | "trips"
  | "sources"
  | "performance"
  | "brokers";

/** The blocks that carry money: never planned unless money is shown. */
export const MONEY_BLOCKS: ReadonlySet<DashboardBlock> = new Set([
  "cash",
  "ownerPayouts",
  "performance",
  "brokers",
]);

export interface DashboardPlan {
  /** Whether the period row carries the Hide money switch. */
  hideMoneySwitch: boolean;
  /** Row 2's side, beside Upcoming trips, in order; "Right now" when it holds money. */
  side: { label: "Right now" | undefined; blocks: DashboardBlock[] };
  /** Row 3, the period's money (Performance and Broker commissions, Sources beside); null without money. */
  period: { main: DashboardBlock[]; side: DashboardBlock[] } | null;
}

/**
 * Money shown: Cash position and Owner payouts (payout:view) beside Upcoming
 * as "Right now", then Performance and Broker commissions (commission:view-all)
 * with Where bookings come from beside them. Money not shown (Operations, or
 * the switch on): the money-free Trips chart and Where bookings come from
 * beside Upcoming, and nothing else.
 */
export function blocksFor(view: MoneyView): DashboardPlan {
  if (!view.shown) {
    return {
      hideMoneySwitch: view.allowed,
      side: { label: undefined, blocks: ["trips", "sources"] },
      period: null,
    };
  }
  return {
    hideMoneySwitch: true,
    side: {
      label: "Right now",
      blocks: view.payouts ? ["cash", "ownerPayouts"] : ["cash"],
    },
    period: {
      main: view.commissions ? ["performance", "brokers"] : ["performance"],
      side: ["sources"],
    },
  };
}
