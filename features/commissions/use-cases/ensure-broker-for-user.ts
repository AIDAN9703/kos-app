import { normalizeEmail, normalizePhone } from "@/shared/domain/contact";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import {
  findBrokerByUser,
  findLoginlessBrokerByEmail,
  getBroker,
  getUserContact,
  loginIsAdmin,
  type BrokerRecord,
} from "../queries/brokers.reads";
import {
  insertBroker,
  linkBrokerToUser,
  lockBrokerForUser,
  reactivateBroker,
} from "../queries/brokers.writes";

/** A record taken over, as it was before: what the log line says changed. */
type EarlierBroker = Pick<BrokerRecord, "name" | "email" | "phone" | "isActive">;

/**
 * When the broker role is granted (by whoever may set roles): the user's
 * broker record, made once, or active again if it had been retired.
 * - A login that already has one keeps it.
 * - Else an outside record with no login and the login's email is theirs
 *   now (`reused`, with `earlier` as it was): linked, active, named as the
 *   login, its rate, Zelle, notes and commissions kept. Only for a login
 *   whose email is confirmed, so nobody signs up with an old broker's
 *   address and is handed their clients; `takeOverByEmail` is Add person >
 *   Broker's, where a super admin typed the address and only that inbox can
 *   sign in. A team record is never taken over, and an admin takes none
 *   (admins never earn).
 * - Else a new one, with its name, email and phone from the account, as
 *   the data migration made them (SCHEMA 8.3): an outside record, or a team
 *   record for an admin.
 */
export const ensureBrokerForUser: UseCase<
  { userId: string; takeOverByEmail?: boolean },
  { brokerId: string; reused: boolean; earlier: EarlierBroker | null }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { user: ["set-role"] });
  await lockBrokerForUser(ctx.tx, input.userId);
  const existing = await findBrokerByUser(ctx.tx, input.userId);
  if (existing) {
    await reactivateBroker(ctx.tx, existing.id);
    return { brokerId: existing.id, reused: false, earlier: null };
  }

  const user = await getUserContact(ctx.tx, input.userId);
  if (!user) throw new AccessDenied("That user doesn't exist.", 404);
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
  const email = normalizeEmail(user.email);
  const login = {
    name: user.name.trim() || fullName || email?.split("@")[0] || "Broker",
    email,
    phone: normalizePhone(user.phone),
  };
  // A staff login (one that opens the admin portal) gets a team record that never earns.
  const staffLogin = await loginIsAdmin(ctx.tx, input.userId);

  if (email && !staffLogin && (user.emailVerified || input.takeOverByEmail === true)) {
    const found = await findLoginlessBrokerByEmail(ctx.tx, email);
    const record = found ? await getBroker(ctx.tx, found.id) : null;
    // The UPDATE matches only while it still has no login, so a record two logins race for goes to one.
    if (record && (await linkBrokerToUser(ctx.tx, record.id, input.userId, login))) {
      const { name, email: was, phone, isActive } = record;
      return { brokerId: record.id, reused: true, earlier: { name, email: was, phone, isActive } };
    }
  }

  const { id } = await insertBroker(ctx.tx, { userId: input.userId, ...login, isTeam: staffLogin });
  return { brokerId: id, reused: false, earlier: null };
};
