/**
 * What Today and the bell show (PORTALS 9.1), from needs-you.data.ts and
 * today.data.ts. Client-safe: types only.
 */

import type { NeedsYouRow } from "./domain/needs-you";
import type { DepartureDay, MoneyLine } from "./domain/today";

export type {
  NeedsYouAction,
  NeedsYouGroup,
  NeedsYouKind,
  NeedsYouRow,
  NeedsYouScope,
} from "./domain/needs-you";
export type { DepartureDay, DepartureRow, MoneyLine, ReadinessChip } from "./domain/today";

/** Needs you for one viewer: every row they may see, soonest first. */
export interface NeedsYouVM {
  viewerUserId: string;
  /** When it was read: the page groups the rows by this until its own clock ticks. */
  generatedAt: Date;
  rows: NeedsYouRow[];
  /** The hero's Waiting on owners: trips still waiting on an owner's answer (waitingOnOwners). */
  waitingOnOwners: number;
}

export interface NextSevenDaysVM {
  days: DepartureDay[];
  /** "Fri 6:00 PM": the next boat to leave, for the empty Needs you. */
  nextDeparture: string | null;
}

export type RecentMoneyVM = MoneyLine[];
