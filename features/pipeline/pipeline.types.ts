import type { AnswerForOwnerTarget } from "@/features/trips/components/AnswerForOwnerDialog";
import type { NeedsYouAction } from "@/features/reports/needs-you.types";
import type { TripStage } from "@/shared/domain/values";
import type { AssignedTo, StaffOption } from "./domain/assign-picker";
import type { Lane } from "./domain/lanes";
import type { Party } from "./domain/next-move";
import type { RowEmblem } from "./domain/row-emblems";
import type { PaidState } from "./domain/row-words";

/**
 * Trips (PORTALS 9.2) as the page shows it: the Leads table over the trips
 * table, each with its own columns (Aidan, 2026-11-02: "they have to display
 * different things anyway"). Client-safe: types only.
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
  /** A countdown chip: "Owner · 18h left", "Guest · pay by 9 PM". */
  | { kind: "chip"; party: Party; label: string }
  | { kind: "ready"; label: string }
  /**
   * Nothing to do; a closed one says why ("Lost", "Cancelled", a lead's
   * "Closed"). The trips table shows its stage chip instead.
   */
  | { kind: "none"; label?: string };

/** One trip in the trips table. */
export interface PipelineRow {
  /** "trip:<id>". */
  key: string;
  kind: "trip";
  id: string;
  /** The trip page. */
  href: string;
  /** "KOS-1042". */
  ref: string;
  /** The stage chip beside the ref, and the row's wash. */
  stage: TripStage;
  /** Under the ref, muted: Request, Staff or Instant book. */
  source: string;
  /** Under the ref and chip: payment, captain, the owner's answer. */
  emblems: RowEmblem[];
  guestName: string;
  /** The boat ("Kismet", "Kismet + 1 more"), or "No boat yet". */
  title: string | null;
  /** When ("Sat, Nov 7 · 10 AM–2 PM"). */
  detail: string | null;
  next: NextCell;
  /** The trip's total. Null when there's nothing to show. */
  totalCents: number | null;
  /** False: a trip's total is never a budget. Kept while the assistant's row summary reads it. */
  budget: boolean;
  paid: PaidState | null;
  /** Admins only. */
  kosKeepsCents: number | null;
  assigned: AssignedTo | null;
  /** A super admin's assign menu: the guest's own broker, offered besides the admins. */
  clientBroker: { userId: string; name: string } | null;
}

/** One lead in the Leads table. */
export interface PipelineLeadRow {
  /** "lead:<id>". */
  key: string;
  id: string;
  /** The lead's page. */
  href: string;
  guestName: string;
  /** To copy: a stand-in login address (…@kos.placeholder) reads as none. */
  email: string | null;
  /** As stored; the table shows it formatted. */
  phone: string | null;
  /** What they want: the day ("Sat, Nov 21", "No date yet")… */
  wants: string;
  /** …over the group, the boat, the place and the budget; null when they said no more. */
  wantsDetail: string | null;
  /** Came in from: Website, Phone, Text, … */
  source: string;
  /** Received, on the team's clock: "Mon, Nov 2" over "9:40 AM". */
  receivedDay: string;
  receivedTime: string;
  /** Reply or Build the trip; a closed lead's muted "Closed". */
  next: NextCell;
  closed: boolean;
  assigned: AssignedTo | null;
  /** A super admin's assign menu: the guest's own broker, offered besides the admins. */
  clientBroker: { userId: string; name: string } | null;
}

/**
 * Which leads the Leads table holds: the open ones (New, Replied) with any
 * lane but Closed, the closed ones on the Closed lane, every one that
 * matches while a search looks across every lane.
 */
export type LeadView = "open" | "closed" | "all";

export interface PipelineVM {
  /** The trips table's page. */
  rows: PipelineRow[];
  /** Trips in the lane shown, after the filters. */
  total: number;
  page: number;
  pageSize: number;
  /** Trips per lane (leads have their own table). */
  counts: Record<Lane, number>;
  /** The Leads table: the first 50, open ones first (the soonest reply due), then the newest closed. */
  leads: PipelineLeadRow[];
  /** Every lead that matches, past the first 50 too. */
  leadTotal: number;
  leadView: LeadView;
  /** The lane shown: "all" while a search looks across every lane. */
  lane: Lane | "all";
  search: string;
  viewerId: string;
  /** Admins: the KOS keeps column. */
  showKosKeeps: boolean;
  /** Admins assign from the row (trip:assign). */
  canAssign: boolean;
  /** A super admin moves a row to or from a broker (commission:manage); a plain admin's broker rows are read only. */
  movesBrokers: boolean;
  /** "/admin/trips" or "/brokers/trips": where a trip opens, and the new door. */
  tripsBase: string;
  /** May start a trip or lead (trip:create): the list's New and a lead's Build the trip. */
  canCreate: boolean;
}

/** The Filters popover's lists. */
export interface PipelineChoices {
  boats: { id: string; name: string }[];
  owners: { id: string; name: string }[];
  /** The brokers with work, for the Assigned filter beside the admins (admins only). */
  brokers: StaffOption[];
}
