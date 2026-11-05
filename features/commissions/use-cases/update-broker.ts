import { brokerHasClients } from "@/features/customers/queries/customers.reads";
import { logEvent } from "@/features/history/log";
import { normalizeEmail, normalizePhone } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { brokerChanges } from "../domain/broker-changes";
import { getBroker, loginIsAdmin } from "../queries/brokers.reads";
import { updateBroker as writeBroker } from "../queries/brokers.writes";

/** A field left out stays as it is. */
export interface UpdateBrokerInput {
  brokerId: string;
  patch: {
    name?: string;
    email?: string | null;
    phone?: string | null;
    isTeam?: boolean;
    defaultCommissionBps?: number | null;
    notes?: string | null;
  };
}

/**
 * One edit to a broker: their rate and team or outside (Broker rates on
 * Money > Commissions), and on their person page their notes and, for a
 * broker with no login, their name, email and phone. A broker with a login
 * keeps the login's name and contact, which are edited on the login. The
 * team has no clients, so a broker with clients stays outside, and admins
 * never earn, so an admin's record stays on the team.
 * What changed goes on the broker's timeline (broker.changed, data.brokerId),
 * on their login when they have one, else on the admin who made it.
 */
export const updateBroker: UseCase<UpdateBrokerInput, void> = async (ctx, input) => {
  requireActorCan(ctx.actor, { commission: ["manage"] });
  const broker = await getBroker(ctx.tx, input.brokerId);
  if (!broker) throw new AccessDenied("That broker doesn't exist.", 404);
  const p = input.patch;
  const contact = p.name !== undefined || p.email !== undefined || p.phone !== undefined;
  if (contact && broker.userId !== null) {
    throw new InvalidFields({ name: ["This broker signs in: change their name and contact on their login."] });
  }
  if (p.isTeam === true && !broker.isTeam && (await brokerHasClients(ctx.tx, broker.id))) {
    throw new InvalidFields({
      isTeam: ["This broker has clients: move or unlink them first. The team has no clients."],
    });
  }
  if (p.isTeam === false && broker.isTeam && broker.userId && (await loginIsAdmin(ctx.tx, broker.userId))) {
    throw new InvalidFields({ isTeam: ["This is an admin: admins are on the team and don't earn commission."] });
  }
  const name = p.name?.trim();
  if (p.name !== undefined && !name) throw new InvalidFields({ name: ["Give the broker a name."] });
  const phone = p.phone === undefined ? undefined : normalizePhone(p.phone);
  if (p.phone?.trim() && !phone) throw new InvalidFields({ phone: ["That phone number looks too short."] });
  const write = {
    ...(name !== undefined ? { name } : {}),
    ...(p.email !== undefined ? { email: normalizeEmail(p.email) } : {}),
    ...(phone !== undefined ? { phone } : {}),
    ...(p.isTeam !== undefined ? { isTeam: p.isTeam } : {}),
    ...(p.defaultCommissionBps !== undefined ? { defaultCommissionBps: p.defaultCommissionBps } : {}),
    ...(p.notes !== undefined ? { notes: p.notes?.trim() || null } : {}),
  };
  await writeBroker(ctx.tx, broker.id, write);
  const change = brokerChanges(broker, write);
  const subjectUserId = broker.userId ?? actorFields(ctx.actor).actorUserId;
  if (change && subjectUserId) {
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
