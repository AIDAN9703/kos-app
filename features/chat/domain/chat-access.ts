import type { Actor } from "@/shared/lib/auth/actor";
import { hasAdminRole } from "@/shared/lib/auth/permissions";

/**
 * Who may read and write a trip's messages: the one rule every chat door
 * applies (ARCHITECTURE 7.1).
 * - The KOS team's side: admins and super admins on any trip; a broker on
 *   the trips assigned to them (their own clients', BUSINESS-RULES 13.3).
 * - The guest's side: the trip's guest, signed in as the login its customer
 *   is linked to, on their own trip only.
 * - A trip still in checkout (a hidden Instant Book trip) has no messages.
 * - A draft the team hasn't sent has none for its guest yet.
 *
 * A trip the rule keeps someone from is "not found", so trip ids can't be
 * probed. Asking for the team's side without being on the team is "Only the
 * KOS team can do that."
 */

/** Which side of a trip's conversation someone reads and writes as: the page they're on decides. */
export type ChatSide = "guest" | "team";

/**
 * Which conversations an inbox lists: the guest's own trips' ("guest"),
 * every trip's (the admins' Messages, "team"), or the trips assigned to the
 * person looking (the broker portal's Messages, "assigned").
 */
export type ChatInbox = "guest" | "team" | "assigned";

/** The side an inbox is read from. */
export const inboxSide = (inbox: ChatInbox): ChatSide => (inbox === "guest" ? "guest" : "team");

/** The person asking, from their session. */
interface ChatViewer {
  userId: string;
  isAdmin: boolean;
  isBroker: boolean;
}

/** The trip asked about. Null: there's no such trip. */
interface ChatTripFacts {
  /** The login the trip's customer is linked to, if any. */
  guestUserId: string | null;
  /** Who the trip is assigned to: an admin, or the guest's own broker. */
  assigneeUserId: string | null;
  /** An Instant Book trip still in checkout. */
  hidden: boolean;
  /** A trip staff saved and haven't sent: not the guest's to see yet. */
  draft: boolean;
}

export type ChatAccess = { ok: true } | { ok: false; status: 403 | 404; message: string };

export const TEAM_ONLY = "Only the KOS team can do that.";
const OK: ChatAccess = { ok: true };
const NOT_FOUND: ChatAccess = { ok: false, status: 404, message: "That trip doesn't exist." };
const REFUSED: ChatAccess = { ok: false, status: 403, message: TEAM_ONLY };

export function chatAccess(
  viewer: ChatViewer,
  side: ChatSide,
  trip: ChatTripFacts | null
): ChatAccess {
  if (side === "team" && !viewer.isAdmin && !viewer.isBroker) return REFUSED;
  if (!trip || trip.hidden) return NOT_FOUND;
  if (side === "guest") {
    return trip.guestUserId === viewer.userId && !trip.draft ? OK : NOT_FOUND;
  }
  return viewer.isAdmin || trip.assigneeUserId === viewer.userId ? OK : NOT_FOUND;
}

/** The same rule for an inbox: anyone signed in has their own; the team's are the team's. */
export function inboxAccess(viewer: ChatViewer, inbox: ChatInbox): ChatAccess {
  if (inbox === "guest") return OK;
  if (inbox === "team") return viewer.isAdmin ? OK : REFUSED;
  return viewer.isAdmin || viewer.isBroker ? OK : REFUSED;
}

/**
 * The same rule for a use case's actor (the door built it after
 * chatAccess): who writes on this side, by their login, or null for anyone
 * the rule keeps out.
 */
export function chatAuthor(actor: Actor, side: ChatSide): string | null {
  if (side === "guest") return actor.kind === "GUEST" ? actor.userId : null;
  const team =
    actor.kind === "STAFF" && (hasAdminRole(actor.roles) || actor.roles.includes("broker"));
  return team ? actor.userId : null;
}
