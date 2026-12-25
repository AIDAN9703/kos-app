import type { RegionId } from "@/shared/domain/values";

/**
 * View models for the Settings sections this module serves (client-safe):
 * Regions and Automations.
 */

/** The months boats go out, first and last (1 to 12, both or neither). From 11 to 4 runs over New Year. */
export interface RegionSeason {
  seasonFrom: number | null;
  seasonTo: number | null;
}

/** One region on Settings > Regions. */
export interface RegionRow extends RegionSeason {
  id: RegionId;
  name: string;
  /** IANA, e.g. America/New_York. */
  timezone: string;
  isActive: boolean;
  /** Every boat in the region, live or not. */
  boatCount: number;
  /** The live ones: a region with any can't be turned off. */
  liveBoatCount: number;
  /** Its trips, any stage: with a boat or a trip, the time zone is fixed. */
  tripCount: number;
}

/** What Settings > Regions shows. */
export interface RegionsPage {
  regions: RegionRow[];
  /** Boats in no region: they can't be on the site until they have one. */
  boatsWithoutRegion: number;
  /** Super admins add and edit regions (settings:edit). */
  canEdit: boolean;
}

/**
 * A region as the pickers see it (the region table, in its order). Off
 * regions come too, so a record already in one still shows it; what a
 * picker offers is pickableRegions (domain/regions.ts).
 */
export interface RegionChoice extends RegionSeason {
  id: RegionId;
  name: string;
  /** IANA, e.g. America/New_York. */
  timezone: string;
  isActive: boolean;
}

/** How one step of a job's last run went. */
export interface AutomationStep {
  name: string;
  label: string;
  /** `waiting` when the run hasn't reached it (still going, or it died first). */
  state: "ok" | "failed" | "waiting";
  error: string | null;
  /** What it did, in words: "3 sent", "$3,913.00 released". Empty when it had nothing to do. */
  counts: string[];
}

/** One scheduled job on Settings > Automations, with its last run. */
export interface AutomationJob {
  job: string;
  title: string;
  schedule: string;
  /** "Tue, Oct 27, 3:00 PM ET"; null where the schedule doesn't run the jobs (anywhere but production). */
  nextRunLabel: string | null;
  /** No run in twice its interval, where the schedule runs it (PORTALS 10.1 row 42). */
  late: boolean;
  lastRun: {
    /** "Mon, Oct 26, 12:44 AM ET" */
    startedLabel: string;
    state: "ok" | "failed" | "running";
    error: string | null;
  } | null;
  steps: AutomationStep[];
}
