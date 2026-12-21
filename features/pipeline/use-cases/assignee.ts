import { getClientBroker } from "@/features/customers/queries/customers.reads";
import type { CustomerMatch } from "@/features/customers/use-cases/find-or-create-customer";
import { isMarketplace, type BookingSource } from "@/shared/domain/values";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import { getAssigneeFacts, keepsLeadTrip } from "../queries/assignee.reads";

/**
 * Who a trip or a lead is assigned to (rule 5.2), decided here for every
 * path that sets it: the team, whose roles take trips (trip:claim: admins,
 * super admins and Operations), or the guest's own broker, nobody else. Every
 * new one for a broker's client goes to that broker, from any source, and
 * stays theirs while admins work on it. Moving one to or from a broker moves
 * its commission, so only a super admin (commission:manage) does that. Not
 * in the barrel: the trips' and leads' use cases call it.
 */

export interface Assignee {
  userId: string;
  name: string;
}

const NOT_ASSIGNABLE = "Pick someone on the KOS team, or the guest's own broker.";

/**
 * The broker a new trip or lead for this guest goes to: the client's broker
 * (getClientBroker), but not on a marketplace's source (those are KOS's),
 * and on a public path only for a guest matched by their login or email: a
 * phone alone could be a stranger's.
 */
async function brokerForNew(
  ctx: Ctx,
  i: { customerId: string; source: BookingSource; matchedBy?: CustomerMatch | null }
) {
  if (isMarketplace(i.source)) return null;
  if (ctx.actor.kind !== "STAFF" && i.matchedBy !== "USER" && i.matchedBy !== "EMAIL") return null;
  return getClientBroker(ctx.tx, i.customerId);
}

/**
 * `to` takes this guest's trip or lead from `from` (null: Unassigned); null
 * unassigns. Returns who it goes to. A broker refused their own is told it's
 * the team's.
 */
export async function checkAssignee(
  ctx: Ctx,
  i: { customerId: string; from: string | null; to: string | null }
): Promise<Assignee | null> {
  const to = i.to === null ? null : await getAssigneeFacts(ctx.tx, i.to);
  if (i.to !== null && !to?.takesWork) {
    const broker = await getClientBroker(ctx.tx, i.customerId);
    if (!to || broker?.userId !== to.userId) {
      if (ctx.actor.kind === "STAFF" && ctx.actor.userId === i.to) {
        throw new AccessDenied("Only the KOS team can do that.");
      }
      throw new InvalidFields({ staffUserId: [NOT_ASSIGNABLE] }, NOT_ASSIGNABLE);
    }
  }
  if (i.from !== i.to) {
    const from = i.from === null ? null : await getAssigneeFacts(ctx.tx, i.from);
    if (from?.brokerId || to?.brokerId) {
      requireActorCan(
        ctx.actor,
        { commission: ["manage"] },
        "Only a super admin can move a trip or lead to or from a broker."
      );
    }
  }
  return to && { userId: to.userId, name: to.name };
}

/**
 * Who a new trip or lead goes to. The client's broker gets it (brokerForNew)
 * unless a super admin gives it to someone else. Otherwise staff keep it, or
 * give it to someone on the team (`requested`), and a form, an email or a website
 * booking leaves it Unassigned. A lead becoming a trip keeps the lead's
 * assignee (`lead`) while they may have it (keepsLeadTrip); otherwise its
 * trip goes the same way as a new one.
 */
export async function assigneeForNew(
  ctx: Ctx,
  i: {
    customerId: string;
    source: BookingSource;
    /** Staff's pick; null or left out: the default. */
    requested?: string | null;
    /** How a public path found the guest (findOrCreateCustomer). */
    matchedBy?: CustomerMatch | null;
    lead?: { staffUserId: string | null };
  }
): Promise<Assignee | null> {
  const self = ctx.actor.kind === "STAFF" ? ctx.actor.userId : null;
  const lead = i.lead?.staffUserId ?? null;
  const keeper = lead !== null && (await keepsLeadTrip(ctx.tx, i.customerId, lead)) ? lead : null;
  const fallback = keeper ?? (await brokerForNew(ctx, i))?.userId ?? self;
  return checkAssignee(ctx, {
    customerId: i.customerId,
    from: fallback,
    to: i.requested ?? fallback,
  });
}

/** Someone on the team (takesWork) a guest's work can go to without asking (a marketplace lead's last worker), or null. */
export async function adminAssignee(ctx: Ctx, userId: string): Promise<Assignee | null> {
  const facts = await getAssigneeFacts(ctx.tx, userId);
  return facts?.takesWork ? { userId: facts.userId, name: facts.name } : null;
}
