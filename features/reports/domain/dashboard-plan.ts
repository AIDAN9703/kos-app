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
  /** Holds commission:view-all (Broker commissions). */
  commissions: boolean;
}

/** A block of the Dashboard below the period row; Upcoming trips is always there. */
export type DashboardBlock = "performance" | "trips" | "sources" | "brokers";

/** The blocks that carry money: never planned unless money is shown. */
export const MONEY_BLOCKS: ReadonlySet<DashboardBlock> = new Set(["performance", "brokers"]);

export interface DashboardPlan {
  /** Whether the period row carries the Hide money switch. */
  hideMoneySwitch: boolean;
  /** The full-width row under the period row, over Upcoming trips: Performance, with money only. */
  top: DashboardBlock[];
  /** Beside Upcoming trips, in order. */
  side: DashboardBlock[];
}

/**
 * Money shown: Performance across the top, then Upcoming trips with Where
 * bookings come from and Broker commissions (commission:view-all) beside it.
 * Money not shown (Operations, or the switch on): no top row, and the
 * money-free Trips chart and Where bookings come from beside Upcoming.
 */
export function blocksFor(view: MoneyView): DashboardPlan {
  if (!view.shown) {
    return { hideMoneySwitch: view.allowed, top: [], side: ["trips", "sources"] };
  }
  return {
    hideMoneySwitch: true,
    top: ["performance"],
    side: view.commissions ? ["sources", "brokers"] : ["sources"],
  };
}
