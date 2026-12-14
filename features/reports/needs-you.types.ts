/**
 * What the bell shows (PORTALS 3.3, the bell), from needs-you.data.ts. Client-safe:
 * types only.
 */

import type { NeedsYouRow } from "./domain/needs-you";

export type {
  NeedsYouAction,
  NeedsYouGroup,
  NeedsYouKind,
  NeedsYouRow,
  NeedsYouScope,
} from "./domain/needs-you";

/** Needs you for one viewer: every row they may see, soonest first. */
export interface NeedsYouVM {
  viewerUserId: string;
  /** When it was read: the bell groups the rows by this until its own clock ticks. */
  generatedAt: Date;
  rows: NeedsYouRow[];
  /** Trips still waiting on an owner's answer (waitingOnOwners); the assistant reports it. */
  waitingOnOwners: number;
}
