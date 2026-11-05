import { requireActorCan } from "@/shared/lib/auth/actor";
import type { UseCase } from "@/shared/lib/use-case";
import { deactivateBrokerForUser, lockBrokerForUser } from "../queries/brokers.writes";

/**
 * When the broker role is taken away (by whoever may set roles): the user's
 * broker row takes no new clients or work. It isn't deleted: its commissions
 * keep their broker, and granting the role again puts it back
 * (ensureBrokerForUser).
 */
export const retireBrokerForUser: UseCase<{ userId: string }, void> = async (ctx, input) => {
  requireActorCan(ctx.actor, { user: ["set-role"] });
  await lockBrokerForUser(ctx.tx, input.userId);
  await deactivateBrokerForUser(ctx.tx, input.userId);
};
