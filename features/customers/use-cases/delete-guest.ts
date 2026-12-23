import { logEvent } from "@/features/history/log";
import { deletedBy, releaseLogin } from "@/features/users/use-cases/delete-login";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorCan, requireActorCan } from "@/shared/lib/auth/actor";
import { ConflictError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { guestDeleteBlock } from "../domain/guest-delete";
import { guestHistory } from "../queries/customers.reads";
import { deleteCustomer, lockCustomer } from "../queries/customers.writes";
import { forgetInResendFlow } from "./forget-in-resend.flow";

/**
 * Staff delete a guest record added by mistake (the person page's ⋯ Delete):
 * only one with nothing on it (guestDeleteBlock), checked again under the
 * row lock. A record with a login is deleted with its login, in this
 * transaction (releaseLogin), which must have no history apart from this
 * record (its broker record goes too when empty). The record's own Activity
 * goes with it (event.customer_id cascades), so the delete is logged once,
 * on whoever did it, with the name only. Their contact in Resend goes right
 * after, so no campaign reaches them (forgetInResendFlow). Needs
 * customer:delete (admins) as well as the team's customer:edit and view-all.
 * `userId`: the login the door checked, or null. Returns the login's id, or
 * null.
 */
export const deleteGuest: UseCase<
  { customerId: string; userId: string | null },
  { userId: string | null }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { customer: ["edit", "view-all"] }, "Only the KOS team can do that.");
  requireActorCan(ctx.actor, { customer: ["delete"] }, "Only an admin can delete a guest.");
  const by = deletedBy(ctx.actor);
  const customer = await lockCustomer(ctx.tx, input.customerId);
  // The door checked this login (or that there was none): not one linked since.
  if (customer.userId !== input.userId) {
    throw new ConflictError("Their record just changed: open their page again.");
  }
  const history = await guestHistory(ctx.tx, customer.id);
  const block =
    history &&
    guestDeleteBlock(history, { mayDeleteClient: actorCan(ctx.actor, { commission: ["manage"] }) });
  if (block) throw new ConflictError(block);

  let brokerId: string | null = null;
  if (customer.userId) {
    requireActorCan(ctx.actor, { user: ["delete"] }, "Only the KOS team can do that.");
    ({ brokerId } = await releaseLogin(ctx, {
      userId: customer.userId,
      apartFromCustomer: customer.id,
      history: "Their login has history: deactivate it instead.",
    }));
  }
  await deleteCustomer(ctx.tx, customer.id);
  const { resendContactId, email } = customer;
  if (resendContactId) ctx.after(() => forgetInResendFlow({ resendContactId, email }));
  await logEvent(ctx, {
    subjectUserId: by,
    type: EVENT_TYPES.PERSON_DELETED,
    summary: `Deleted ${customer.name}`,
    data: {
      kind: "guest",
      customerId: customer.id,
      userId: customer.userId,
      brokerId,
      name: customer.name,
    },
  });
  return { userId: customer.userId };
};
