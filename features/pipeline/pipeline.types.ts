import type { AnswerForOwnerTarget } from "@/features/trips/components/AnswerForOwnerDialog";
import type { NeedsYouAction } from "@/features/reports/today.types";
import type { Lane } from "./domain/lanes";
import type { Party } from "./domain/next-move";
import type { PaidState } from "./domain/row-words";

/**
 * Trips' one list over leads and trips (PORTALS 9.2), as the page shows it.
 * Client-safe: types only.
 */

/** The Next cell: one gold verb, or whose move it is. */
export type NextCell =
  /** A gold verb that opens a page: the lead with its reply box, the composer, the trip. */
  | { kind: "link"; label: string; href: string }
  /** Answer for the owner, in place (the shared dialog). */
  | { kind: "answer"; label: string; target: AnswerForOwnerTarget }
  /** Assign a captain, in place. */
  | { kind: "captain"; label: string; tripId: string; tripBoatId: string; boatName: string }
  /** Send the quote (again) or the balance link, at once: by email, and by text with consent. */
  | {
      kind: "send";
      send: "quote" | "balance";
      label: string;
      tripId: string;
      email: boolean;
      sms: boolean;
    }
  /** Nudge the guest in place: the quote link again (Needs you's dialog). */
  | { kind: "nudge"; label: string; action: Extract<NeedsYouAction, { do: "nudge" }> }
  /** A countdown chip: "Owner · 18h left", "Guest · hold ends 9 PM". */
  | { kind: "chip"; party: Party; label: string }
  | { kind: "ready"; label: string }
  /** Nothing to do; a closed trip says why, muted ("Lost", "Cancelled"). */
  | { kind: "none"; label?: string };

export interface PipelineRow {
  /** "lead:<id>" or "trip:<id>". */
  key: string;
  kind: "lead" | "trip";
  id: string;
  /** The trip page or the lead. */
  href: string;
  /** "KOS-1042", or "Lead". */
  ref: string;
  /** Under the ref, muted: Request, Staff or Instant book; a lead's channel. */
  source: string;
  guestName: string;
  /** The boat ("Kismet", "+1 more") or what a lead asked ("Wants Sat Nov 21"). */
  title: string | null;
  /** When ("Sat Nov 7 · 10 AM–2 PM"), or a lead's group and place. */
  detail: string | null;
  next: NextCell;
  /** A trip's total; a lead's budget (with `budget`). Null when there's nothing to show. */
  totalCents: number | null;
  budget: boolean;
  paid: PaidState | null;
  /** Admins only; null on a lead. */
  kosKeepsCents: number | null;
  assigned: { userId: string; name: string } | null;
}

export interface PipelineVM {
  rows: PipelineRow[];
  /** Rows in the lane shown, after the filters. */
  total: number;
  page: number;
  pageSize: number;
  counts: Record<Lane, number>;
  /** The lane shown: "all" while a search looks across every lane. */
  lane: Lane | "all";
  search: string;
  viewerId: string;
  /** Admins: the KOS keeps column. */
  showKosKeeps: boolean;
  /** Admins assign from the row; everyone claims. */
  canAssign: boolean;
  /** "/admin/trips" or "/brokers/trips": where a trip opens, and the new door. */
  tripsBase: string;
}

/** The Filters popover's lists. */
export interface PipelineChoices {
  boats: { id: string; name: string }[];
  owners: { id: string; name: string }[];
}
