import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { brokerHistory } from "../queries/brokers.reads";
import { lockBroker, removeBroker } from "../queries/brokers.writes";

/**
 * Delete a broker record with no login (its person page's ⋯ Delete broker),
 * only while nothing keeps it: no commissions (cancelled ones too) and no
 * clients. A record with a login goes with its login's Delete. One
 * person.deleted line on the admin who did it (the name only). Its
 * broker.changed rows stay where they were logged. Super admins.
 */
export const deleteBroker: UseCase<{ brokerId: string }, { name: string }> = async (ctx, input) => {
  requireActorCan(
    ctx.actor,
    { commission: ["manage"] },
    "Only a super admin can delete a broker record."
  );
  const by = actorFields(ctx.actor).actorUserId;
  if (!by) throw new AccessDenied("Only the KOS team can do that.");
  const broker = await lockBroker(ctx.tx, input.brokerId);
  if (broker.userId !== null) throw new ConflictError("They sign in: delete their login instead.");
  const history = await brokerHistory(ctx.tx, broker.id);
  if (history.commissions > 0) {
    throw new ConflictError(
      "They have commissions, so their record stays. Deactivate them instead."
    );
  }
  if (history.clients > 0) throw new ConflictError("They have clients: move or unlink them first.");
  await removeBroker(ctx.tx, broker.id);
  await logEvent(ctx, {
    subjectUserId: by,
    type: EVENT_TYPES.PERSON_DELETED,
    summary: `Deleted ${broker.name}`,
    data: { kind: "broker", brokerId: broker.id, name: broker.name },
  });
  return { name: broker.name };
};
