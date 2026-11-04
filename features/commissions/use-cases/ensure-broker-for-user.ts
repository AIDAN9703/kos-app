import { normalizeEmail, normalizePhone } from "@/shared/domain/contact";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { findBrokerByUser, getUserContact } from "../queries/brokers.reads";
import { insertBroker, lockBrokerForUser, reactivateBroker } from "../queries/brokers.writes";

/**
 * The user's broker record, made once: an outside broker, with its name,
 * email and phone from the account, as the data migration made them (SCHEMA
 * 8.3). A record from an earlier grant is reused as it is, in the pickers or
 * not. The caller has checked who may ask.
 */
export async function brokerRecordFor(ctx: Ctx, userId: string): Promise<string> {
  await lockBrokerForUser(ctx.tx, userId);
  const existing = await findBrokerByUser(ctx.tx, userId);
  if (existing) return existing.id;

  const user = await getUserContact(ctx.tx, userId);
  if (!user) throw new AccessDenied("That user doesn't exist.", 404);
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
  const email = normalizeEmail(user.email);
  const { id } = await insertBroker(ctx.tx, {
    userId,
    name: user.name.trim() || fullName || email?.split("@")[0] || "Broker",
    email,
    phone: normalizePhone(user.phone),
    isTeam: false,
  });
  return id;
}

/**
 * When the broker role is granted (by whoever may set roles): the user's
 * broker record, put back in the pickers if it had left them.
 */
export const ensureBrokerForUser: UseCase<{ userId: string }, { brokerId: string }> = async (
  ctx,
  input
) => {
  requireActorCan(ctx.actor, { user: ["set-role"] });
  const brokerId = await brokerRecordFor(ctx, input.userId);
  await reactivateBroker(ctx.tx, brokerId);
  return { brokerId };
};
