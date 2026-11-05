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

/** The boat's export feed link, busy times only (rule 10.5). */
export interface BoatFeedLink {
  url: string | null;
  /** Why there's no link (the signing secret isn't set). */
  error: string | null;
  /** Bumped to retire every link handed out so far. */
  version: number;
}
