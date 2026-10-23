import type { BlockKind } from "@/shared/domain/values";

/** An iCal feed the boat imports busy times from (the admin boat calendar). */
export interface ExternalCalendarRow {
  id: string;
  name: string;
  icalUrl: string;
  enabled: boolean;
  lastSyncedAt: Date | null;
  /** The last sync's error; null when it worked. */
  lastError: string | null;
}

/** A block on the boat's calendar, as the admin boat calendar lists it. */
export interface BoatBlockRow {
  id: string;
  kind: BlockKind;
  startsAt: Date;
  endsAt: Date;
  /** The end plus the boat's turnaround: when the boat is free again. */
  busyUntil: Date;
  note: string | null;
  /** Made by the boat's owner account (the owner can remove it too). */
  createdByOwnerSide: boolean;
}

/** The boat's export feed link, busy times only (rule 10.5). */
export interface BoatFeedLink {
  url: string | null;
  /** Why there's no link (the signing secret isn't set). */
  error: string | null;
  /** Bumped to retire every link handed out so far. */
  version: number;
}
