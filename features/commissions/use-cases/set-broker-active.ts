import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { ConflictError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { brokerChanges } from "../domain/broker-changes";
import { lockBroker, updateBroker as writeBroker } from "../queries/brokers.writes";

/**
 * Deactivate or reactivate a broker record with no login (its person page's
 * ⋯). A deactivated one is off Broker rates; anything it's owed stays on
 * Commissions and payable, and adding a broker login with its email
 * (Add person > Broker) makes it active again. A record with a login follows
 * its login and its broker role instead. Logged on the broker's timeline
 * (broker.changed, data.brokerId), on the admin who did it. Super admins.
 */
export const setBrokerActive: UseCase<{ brokerId: string; active: boolean }, void> = async (
  ctx,
  input
) => {
  requireActorCan(
    ctx.actor,
    { commission: ["manage"] },
    "Only a super admin can change a broker record."
  );
  const broker = await lockBroker(ctx.tx, input.brokerId);
  if (broker.userId !== null) {
    throw new ConflictError(
      input.active
        ? "They sign in: their broker record follows their login and its Broker access."
        : "They sign in: deactivate their login instead."
    );
  }
  const change = brokerChanges(broker, { isActive: input.active });
  if (!change) return;
  await writeBroker(ctx.tx, broker.id, { isActive: input.active });
  const subjectUserId = actorFields(ctx.actor).actorUserId;
  if (subjectUserId) {
    await logEvent(ctx, {
      subjectUserId,
      type: EVENT_TYPES.BROKER_CHANGED,
      summary: change.summary,
      before: change.before,
      after: change.after,
      data: { brokerId: broker.id },
    });
  }
};
