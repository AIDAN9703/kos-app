import "server-only";

import { db } from "@/database/client";
import { linkCustomerToUser } from "@/features/customers/use-cases";
import { alertAccessChange } from "@/features/messaging/access-alerts";
import { userService } from "@/features/users/user.service";
import { staffActor } from "@/shared/lib/auth/actor";
import { holdsAdminPortal, type Role } from "@/shared/lib/auth/permissions";
import { displayName } from "@/shared/lib/auth/session-user";
import { InvalidFields, parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import {
  addBrokerSchema,
  brokerActiveSchema,
  brokerIdSchema,
  brokerPatchSchema,
} from "./broker.validation";
import { findLoginByEmail } from "./queries/brokers.reads";
import { addBrokerLogin, deleteBroker, setBrokerActive, updateBroker } from "./use-cases";

/**
 * Brokers (commission:manage, super admins). A broker signs in: Add person >
 * Broker makes the login, its broker record and its rate, then emails them
 * how to sign in. Their rate and Zelle are edited on their person page. A
 * broker record with no login is edited, deactivated or deleted on its own
 * person page.
 */

/** Add person > Broker refused: the email is already a login's. `personId` opens their page. */
export class EmailHasLogin extends InvalidFields {
  constructor(
    message: string,
    readonly personId: string
  ) {
    super({ email: [message] });
    this.name = "EmailHasLogin";
  }
}

export interface AddBrokerResult {
  userId: string;
  /** Null when the record didn't save (accessIncomplete). */
  brokerId: string | null;
  /** An earlier broker record with no login and their email is theirs now. */
  reused: boolean;
  /** The set-up email went ("as a broker"). */
  emailed: boolean;
  /** The login was made but its broker record and rate didn't save; no email went. */
  accessIncomplete: boolean;
}

/**
 * Add person > Broker: a broker who signs in, at their rate (super admins:
 * team:manage and commission:manage).
 * 1. An email that's already a login's is refused (EmailHasLogin): nothing
 *    is made, and the message points to their page.
 * 2. Better Auth makes the login with the broker role in the same call, so
 *    the set-up email, worded when it's sent, says "as a broker".
 * 3. One use case: the broker record (an earlier one with no login and this
 *    email is reused), the roles change in the log, and the rate.
 * 4. Every super admin is emailed that they were added as a broker, by whom
 *    and when (alertAccessChange), whether or not step 3 saved: the login
 *    holds the broker role either way. It never throws.
 * 5. The set-up email, only once step 3 committed. If it didn't, the login
 *    stays with no record (`accessIncomplete`) and nothing is sent to them.
 * 6. Their guest record, linked once their email is verified (usually later,
 *    by the auth hooks).
 */
export async function addBroker(raw: unknown): Promise<AddBrokerResult> {
  const me = await assertCan({
    user: ["create", "set-role"],
    team: ["manage"],
    commission: ["manage"],
  });
  const input = parseOrThrow(addBrokerSchema, raw);
  const email = input.email.trim().toLowerCase();

  const login = await findLoginByEmail(db, email);
  if (login) throw emailHasLogin(login);

  let userId: string;
  try {
    ({ id: userId } = await userService.createUser({
      firstName: input.firstName,
      lastName: input.lastName,
      email,
      phoneNumber: input.phoneNumber ?? null,
      roles: ["broker"],
    }));
  } catch (error) {
    // Made by someone else since the check above.
    if (error instanceof UserFacingError && error.status === 409) {
      const now = await findLoginByEmail(db, email);
      if (now) throw emailHasLogin(now);
    }
    throw error;
  }

  let added: { brokerId: string; reused: boolean } | null = null;
  try {
    added = await runUseCase(
      addBrokerLogin,
      { userId, rateBps: input.commissionPercent },
      staffActor(me)
    );
  } catch (error) {
    console.error("[addBroker] broker record failed", error);
  }
  await alertAccessChange({
    kind: "invited",
    person: { id: userId, name: displayName(input.firstName, input.lastName, email), email },
    by: { name: me.name, email: me.email },
    before: [],
    after: ["broker"],
    at: new Date(),
  });
  if (added) await userService.sendPasswordEmail(email);

  try {
    await runUseCase(linkCustomerToUser, { userId }, staffActor(me));
  } catch (error) {
    console.error("[addBroker] customer link failed", error);
  }
  return {
    userId,
    brokerId: added?.brokerId ?? null,
    reused: added?.reused ?? false,
    emailed: added !== null,
    accessIncomplete: added === null,
  };
}

/**
 * Where the refusal points: their page, and what to do there. A login whose
 * email isn't confirmed may not be the person it names: turning on Broker
 * then takes over no earlier broker record (ensureBrokerForUser), so it's
 * said.
 */
function emailHasLogin(login: {
  id: string;
  roles: Role[];
  deactivated: boolean;
  emailVerified: boolean;
}): EmailHasLogin {
  const message = login.roles.includes("broker")
    ? "They're already a broker: open their page."
    : holdsAdminPortal(login.roles)
      ? "That's a KOS team login, and admins don't earn commission."
      : login.deactivated
        ? "They already have a login, and it's deactivated: open their page, reactivate it, then turn on Broker in Access."
        : !login.emailVerified
          ? "They already have a login, but haven't confirmed its email: once they've signed in, open their page and turn on Broker in Access."
          : "They already have a login: open their page and turn on Broker in Access.";
  return new EmailHasLogin(message, login.id);
}

/** One edit, from their person page. Field errors come back by field name. */
export async function updateBrokerRecord(rawId: unknown, rawPatch: unknown): Promise<void> {
  const me = await assertCan({ commission: ["manage"] });
  const brokerId = parseOrThrow(brokerIdSchema, rawId);
  const { commissionPercent, ...rest } = parseOrThrow(brokerPatchSchema, rawPatch);
  await runUseCase(
    updateBroker,
    {
      brokerId,
      patch: {
        ...rest,
        ...(commissionPercent !== undefined ? { defaultCommissionBps: commissionPercent } : {}),
      },
    },
    staffActor(me)
  );
}

/** Deactivate or reactivate a broker record with no login. */
export async function setBrokerRecordActive(rawId: unknown, rawActive: unknown): Promise<void> {
  const me = await assertCan({ commission: ["manage"] });
  const brokerId = parseOrThrow(brokerIdSchema, rawId);
  const active = parseOrThrow(brokerActiveSchema, rawActive);
  await runUseCase(setBrokerActive, { brokerId, active }, staffActor(me));
}

/** Delete a broker record with no login, no commissions and no clients. */
export async function deleteBrokerRecord(rawId: unknown): Promise<void> {
  const me = await assertCan({ commission: ["manage"] });
  const brokerId = parseOrThrow(brokerIdSchema, rawId);
  await runUseCase(deleteBroker, { brokerId }, staffActor(me));
}
