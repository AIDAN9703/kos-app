import "server-only";

import { z } from "zod";
import { userService } from "@/features/users/user.service";
import { staffActor } from "@/shared/lib/auth/actor";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertSignedIn, can } from "@/shared/lib/utils/auth-utils";
import { assertTripAccess } from "./trip-access";
import { assignTrip, claimTrip } from "./use-cases";

/**
 * Claim and assign from a Trips row, and the staff who can be assigned (the
 * Trips list's own door is features/pipeline).
 */

const tripId = z.string().uuid("That trip id isn't valid.");
const staffUserId = z.string().uuid("Pick an admin or a broker.").nullable();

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
