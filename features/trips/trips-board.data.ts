import "server-only";

import { cache } from "react";
import { z } from "zod";
import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import type { StaffScope } from "@/features/inquiries/inquiry.types";
import { userService } from "@/features/users/user.service";
import { staffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, assertSignedIn, can } from "@/shared/lib/utils/auth-utils";
import { attentionFlagsFor } from "./board.searchParams";
import type { BoardRow } from "./board.types";
import { getBoardRows } from "./queries/trip-views.reads";
import { listTripIds } from "./queries/trips.reads";
import { assertTripAccess } from "./trip-access";
import { tripListFiltersSchema } from "./trip.validation";
import { assignTrip, claimTrip } from "./use-cases";

/**
 * Trips by stage for the assistant's tools, plus claim, assign and the staff
 * who can be assigned (the Trips list's own door is features/pipeline). A
 * broker's lists are their own trips plus
 * the unassigned ones (section 9); listTripIds applies that scope and never
 * returns a hidden Instant Book trip (risk 16).
 */

/** The policy once per request: the attention flags read it. */
const policy = cache(() => getPolicy(db));

const tripId = z.string().uuid("That trip id isn't valid.");
const staffUserId = z.string().uuid("Pick an admin or a broker.").nullable();

/** The signed-in admin or broker (trip:view; only staff hold it) and which trips they see. */
async function staffScope(): Promise<{ user: SessionUser; scope: StaffScope }> {
  const user = await assertCan({ trip: ["view"] });
  return { user, scope: { userId: user.id, viewAll: can(user, { trip: ["view-all"] }) } };
}

/**
 * The trips board: one page of rows for the filters in raw (TripListFilters).
 * Without trip:view-economics (a broker) the owner-pay flags are left off the
 * rows and filtering by one is ignored (section 9: brokers never see owner
 * pay); attentionFlagsFor gives the screen the same list.
 */
export async function getTripsBoard(raw: unknown): Promise<{ rows: BoardRow[]; total: number }> {
  const { user, scope } = await staffScope();
  const allowed = attentionFlagsFor(can(user, { trip: ["view-economics"] }));
  const parsed = parseOrThrow(tripListFiltersSchema, raw);
  const filters =
    parsed.attention && !allowed.includes(parsed.attention) ? { ...parsed, attention: undefined } : parsed;
  const { ids, total } = await listTripIds(db, filters, scope);
  const rows = await getBoardRows(db, ids, new Date(), await policy());
  return { rows: rows.map((r) => ({ ...r, attention: r.attention.filter((f) => allowed.includes(f)) })), total };
}

export async function claimTripFromBoard(id: string): Promise<void> {
  const input = { tripId: parseOrThrow(tripId, id) };
  const { user } = await assertTripAccess(input.tripId, "claim");
  await runUseCase(claimTrip, input, staffActor(user));
}

/** Null unassigns. */
export async function assignTripFromBoard(id: string, userId: string | null): Promise<void> {
  const input = { tripId: parseOrThrow(tripId, id), staffUserId: parseOrThrow(staffUserId, userId) };
  const { user } = await assertTripAccess(input.tripId, "assign");
  await runUseCase(assignTrip, input, staffActor(user));
}

/**
 * Admins and brokers a trip or an inquiry can be assigned to: for anyone who
 * assigns either (the board, the trip page and composer, the inbox).
 * getAdmins' rule (admin or broker, active, not deactivated) is stricter than
 * what assign accepts, so everyone listed can be picked.
 */
export async function getAssignableStaff(): Promise<{ userId: string; name: string }[]> {
  const user = await assertSignedIn();
  if (!can(user, { trip: ["assign"] }) && !can(user, { inquiry: ["assign"] })) throw new AccessDenied();
  const staff = await userService.getAdmins();
  return staff
    .map((s) => ({
      userId: s.id,
      name: [s.firstName, s.lastName].filter(Boolean).join(" ").trim() || s.email,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
