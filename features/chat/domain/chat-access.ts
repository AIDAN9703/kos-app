import type { Actor } from "@/shared/lib/auth/actor";
import {
  holdsAdminPortal,
  rolesCan,
  type PermissionRequest,
  type Role,
} from "@/shared/lib/auth/permissions";

/**
 * Who may read and write a trip's messages: the one rule every chat door
 * applies (ARCHITECTURE 7.1).
 * - The KOS team's side: staff in the admin portal (portal:admin) who see
 *   every trip (trip:view-all) on any trip; a broker on the trips assigned
 *   to them (their own clients', BUSINESS-RULES 13.3). Writing there, and
 *   marking it read, is for those who also write to guests (trip:send):
 *   Finance read it only (chatAuthor).
 * - The guest's side: the trip's guest, signed in as the login its customer
 *   is linked to, on their own trip only.
 * - A trip still in checkout (a hidden Instant Book trip) has no messages.
 * - A draft the team hasn't sent has none for its guest yet.
 *
 * A trip the rule keeps someone from is "not found", so trip ids can't be
 * probed. Asking for the team's side without being on the team is "Only the
 * KOS team can do that."; staff who only read it (Finance) are told so when
 * they write there or mark it read (chatWriteRefusal).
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

/** The person asking, from their session (chatViewer). */
export interface ChatViewer {
  userId: string;
  /**
   * On the KOS team's side at all: staff (portal:admin) or a broker, who
   * see trips (trip:view).
   */
  team: boolean;
  /** Every trip's team side, not only the ones assigned to them: staff with trip:view-all. */
  everyTrip: boolean;
}

/** The chat's view of a signed-in person: their roles decide both, the way every door asks. */
export function chatViewer(user: {
  id: string;
  roles: readonly Role[];
  isStaff: boolean;
  isBroker: boolean;
}): ChatViewer {
  const team = (user.isStaff || user.isBroker) && rolesCan([...user.roles], { trip: ["view"] });
  return {
    userId: user.id,
    team,
    everyTrip: team && user.isStaff && rolesCan([...user.roles], { trip: ["view-all"] }),
  };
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
/** Said to staff who read the team's side but don't write there (Finance). */
export const READ_ONLY = "You can read these messages, not write here.";
const OK: ChatAccess = { ok: true };
const NOT_FOUND: ChatAccess = { ok: false, status: 404, message: "That trip doesn't exist." };
const REFUSED: ChatAccess = { ok: false, status: 403, message: TEAM_ONLY };

export function chatAccess(
  viewer: ChatViewer,
  side: ChatSide,
  trip: ChatTripFacts | null
): ChatAccess {
  if (side === "team" && !viewer.team) return REFUSED;
  if (!trip || trip.hidden) return NOT_FOUND;
  if (side === "guest") {
    return trip.guestUserId === viewer.userId && !trip.draft ? OK : NOT_FOUND;
  }
  return viewer.everyTrip || trip.assigneeUserId === viewer.userId ? OK : NOT_FOUND;
}

/**
 * The same rule for an inbox: anyone signed in has their own; every trip's
 * is for staff who see every trip; the assigned one is the team's.
 */
export function inboxAccess(viewer: ChatViewer, inbox: ChatInbox): ChatAccess {
  if (inbox === "guest") return OK;
  if (inbox === "team") return viewer.everyTrip ? OK : REFUSED;
  return viewer.team ? OK : REFUSED;
}

/**
 * Writing on the team's side, and marking it read for the whole team: the
 * roles that write to guests (trip:send) as well as see trips. Admins, super
 * admins, Operations and brokers; Finance read it and don't (staff roles
 * spec: Finance change nothing but payments).
 */
const TEAM_WRITES: PermissionRequest = { trip: ["view", "send"] };

/**
 * The same rule for a use case's actor (the door built it after
 * chatAccess): who writes on this side, by their login, or null for anyone
 * the rule keeps out. On the team's side that's TEAM_WRITES: someone who
 * only reads it (Finance) is null, so they neither write nor mark it read.
 */
export function chatAuthor(actor: Actor, side: ChatSide): string | null {
  if (side === "guest") return actor.kind === "GUEST" ? actor.userId : null;
  const team =
    actor.kind === "STAFF" &&
    (holdsAdminPortal(actor.roles) || actor.roles.includes("broker")) &&
    rolesCan([...actor.roles], TEAM_WRITES);
  return team ? actor.userId : null;
}

/**
 * Why chatAuthor said no, in this actor's words: staff in the admin portal
 * who see trips but don't write to guests (Finance) read the team's side, so
 * they're told they only read it; anyone else, that it's the KOS team's.
 */
export function chatWriteRefusal(actor: Actor, side: ChatSide): string {
  const readsTeamSide =
    side === "team" &&
    actor.kind === "STAFF" &&
    holdsAdminPortal(actor.roles) &&
    rolesCan([...actor.roles], { trip: ["view"] });
  return readsTeamSide ? READ_ONLY : TEAM_ONLY;
}
