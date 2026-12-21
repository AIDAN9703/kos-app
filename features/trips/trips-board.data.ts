import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { getClientBroker } from "@/features/customers/queries/customers.reads";
import type { AssignChoices } from "@/features/pipeline/domain/assign-picker";
import { getAssigneeFacts } from "@/features/pipeline/queries/assignee.reads";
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

const tripId = z.string().guid("That trip id isn't valid.");
const staffUserId = z
  .string()
  .guid("Pick someone on the KOS team, or the guest's own broker.")
  .nullable();

export async function claimTripFromBoard(id: string): Promise<void> {
  const input = { tripId: parseOrThrow(tripId, id) };
  const { user } = await assertTripAccess(input.tripId, "claim");
  await runUseCase(claimTrip, input, staffActor(user));
}

/** Null unassigns. */
export async function assignTripFromBoard(id: string, userId: string | null): Promise<void> {
  const input = {
    tripId: parseOrThrow(tripId, id),
    staffUserId: parseOrThrow(staffUserId, userId),
  };
  const { user } = await assertTripAccess(input.tripId, "assign");
  await runUseCase(assignTrip, input, staffActor(user));
}

/**
 * Who a trip or an inquiry can be assigned to, for anyone who assigns either
 * (the board, the trip page and composer, the lead page): the team whose
 * roles take trips (trip:claim: admins, super admins and Operations, as
 * `admins`), and
 * for one guest's (`customerId`) their own broker, with what decides the
 * picker (assignOptions, assignLock). Everyone offered can be picked; moving
 * one to or from a broker is a super admin's.
 */
export async function getAssignChoices(
  o: { customerId?: string; assignedId?: string | null } = {}
): Promise<AssignChoices> {
  const user = await assertSignedIn();
  if (!can(user, { trip: ["assign"] }) && !can(user, { inquiry: ["assign"] }))
    throw new AccessDenied();
  const admins = await userService.getTripTakers();
  const broker = o.customerId ? await getClientBroker(db, o.customerId) : null;
  const assigned = o.assignedId ? await getAssigneeFacts(db, o.assignedId) : null;
  return {
    admins: admins
      .map((s) => ({
        userId: s.id,
        name: [s.firstName, s.lastName].filter(Boolean).join(" ").trim() || s.email,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    clientBroker: broker && { userId: broker.userId, name: broker.name },
    movesBrokers: can(user, { commission: ["manage"] }),
    assignedBroker: assigned?.brokerId != null,
  };
}
