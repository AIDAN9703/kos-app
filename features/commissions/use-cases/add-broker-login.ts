import { logEvent } from "@/features/history/log";
import { recordRoleChange } from "@/features/users/use-cases/record-role-change";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { brokerChanges } from "../domain/broker-changes";
import { getBroker } from "../queries/brokers.reads";
import { updateBroker as writeBroker } from "../queries/brokers.writes";
import { ensureBrokerForUser } from "./ensure-broker-for-user";
import { formatBps } from "@/shared/money/cents";

interface AddBrokerLoginInput {
  /** The login Better Auth just made, holding the broker role. */
  userId: string;
  /** Their usual rate (required: with none, their trips earn nothing). */
  rateBps: number;
}

/**
 * Add person > Broker, once Better Auth has made the login with the broker
 * role: their broker record (an outside record with no login and their
 * email is theirs now, the super admin having typed it, else a new one:
 * ensureBrokerForUser), the roles change in the log (recordRoleChange), and
 * their rate. The rate goes on the broker's timeline (broker.changed,
 * data.brokerId, on their login), with what taking over an earlier record
 * changed on it (active again, its name, email and phone). Super admins
 * (team:manage, commission:manage).
 */
export const addBrokerLogin: UseCase<
  AddBrokerLoginInput,
  { brokerId: string; reused: boolean }
> = async (ctx, input) => {
  requireActorCan(
    ctx.actor,
    { team: ["manage"], commission: ["manage"] },
    "Only a super admin can add a broker."
  );
  const { brokerId, reused, earlier } = await ensureBrokerForUser(ctx, {
    userId: input.userId,
    takeOverByEmail: true,
  });
  // Its own ensureBrokerForUser finds the record just made or linked.
  await recordRoleChange(ctx, { userId: input.userId, before: [], after: ["broker"] });

  const record = await getBroker(ctx.tx, brokerId);
  if (!record) throw new AccessDenied("That broker doesn't exist.", 404);
  await writeBroker(ctx.tx, brokerId, { defaultCommissionBps: input.rateBps });
  const was = record.defaultCommissionBps;
  const change = brokerChanges(
    { ...record, ...earlier },
    {
      defaultCommissionBps: input.rateBps,
      ...(earlier
        ? { isActive: record.isActive, name: record.name, email: record.email, phone: record.phone }
        : {}),
    }
  );
  const kept = reused
    ? `, with their earlier broker record${was !== null && was !== input.rateBps ? ` (rate was ${formatBps(was)})` : ""}`
    : "";
  await logEvent(ctx, {
    subjectUserId: input.userId,
    type: EVENT_TYPES.BROKER_CHANGED,
    summary: `Broker added at ${formatBps(input.rateBps)}${kept}`,
    before: change?.before ?? {},
    after: change?.after ?? {},
    data: { brokerId },
  });
  return { brokerId, reused };
};
