import { normalizeEmail, normalizePhone } from "@/shared/domain/contact";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { findBrokerByUser, getUserContact } from "../queries/brokers.reads";
import { insertBroker, lockBrokerForUser, reactivateBroker } from "../queries/brokers.writes";

/**
 * When the broker role is granted (by whoever may set roles): the user's
 * broker row, created once, on the team. A row from an earlier grant is
 * reused, and put back in the pickers if it had left them. Its name, email
 * and phone come from the account, as the data migration made them (SCHEMA
 * 8.3).
 */
export const ensureBrokerForUser: UseCase<{ userId: string }, { brokerId: string }> = async (
  ctx,
  input
) => {
  requireActorCan(ctx.actor, { user: ["set-role"] });
  await lockBrokerForUser(ctx.tx, input.userId);
  const existing = await findBrokerByUser(ctx.tx, input.userId);
  if (existing) {
    if (!existing.isActive) await reactivateBroker(ctx.tx, existing.id);
    return { brokerId: existing.id };
  }

  const user = await getUserContact(ctx.tx, input.userId);
  if (!user) throw new AccessDenied("That user doesn't exist.", 404);
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
  const email = normalizeEmail(user.email);
  const { id } = await insertBroker(ctx.tx, {
    userId: input.userId,
    name: user.name.trim() || fullName || email?.split("@")[0] || "Broker",
    email,
    phone: normalizePhone(user.phone),
    isTeam: true,
  });
  return { brokerId: id };
};
