import { logEvent } from "@/features/history/log";
import { isRelayAddress, normalizeEmail, normalizePhone } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import * as customerReads from "../queries/customers.reads";
import * as customerWrites from "../queries/customers.writes";

/**
 * A verified email links the unlinked customer with that email, or creates one
 * if there is none (source 'account'). It never relinks a customer that
 * belongs to another user. Idempotent: a user who already has a customer gets
 * it back with `linked: false`. Called from the Better Auth hooks (SYSTEM) and
 * from assertMyTrip (the guest, for themselves only).
 */
export const linkCustomerToUser: UseCase<
  { userId: string },
  { customerId: string | null; linked: boolean }
> = async (ctx, input) => {
  if (ctx.actor.kind === "GUEST" && ctx.actor.userId !== input.userId) {
    throw new AccessDenied(undefined, 403);
  }
  if (ctx.actor.kind === "OWNER") throw new AccessDenied(undefined, 403);

  const existing = await customerReads.findCustomerByUser(ctx.tx, input.userId);
  if (existing) return { customerId: existing.id, linked: false };

  const user = await customerReads.getUserContact(ctx.tx, input.userId);
  const email = normalizeEmail(user?.email);
  if (!user || !user.emailVerified || !email || isRelayAddress(email)) {
    return { customerId: null, linked: false };
  }

  await customerWrites.lockContactKey(ctx.tx, `email:${email}`);
  // Re-check under the lock: a concurrent sign-in may have linked it already.
  const raced = await customerReads.findCustomerByUser(ctx.tx, input.userId);
  if (raced) return { customerId: raced.id, linked: false };

  const byEmail = await customerReads.findCustomerByEmail(ctx.tx, email);
  if (byEmail) {
    if (byEmail.userId !== null) return { customerId: null, linked: false };
    const customer = await customerWrites.lockCustomer(ctx.tx, byEmail.id);
    await customerWrites.updateCustomer(ctx.tx, customer.id, {
      userId: user.id,
      // A verified phone fills a blank one; nothing is overwritten.
      ...(customer.phone === null && user.phoneVerified && normalizePhone(user.phoneNumber)
        ? { phone: normalizePhone(user.phoneNumber) }
        : {}),
      updatedAt: ctx.now,
    });
    await logEvent(ctx, {
      customerId: customer.id,
      subjectUserId: user.id,
      type: EVENT_TYPES.CUSTOMER_LINKED,
      summary: "Linked to the customer's account (verified email)",
      before: { userId: null },
      after: { userId: user.id },
    });
    return { customerId: customer.id, linked: true };
  }

  const created = await customerWrites.insertCustomer(ctx.tx, {
    name: user.name.trim() || email.split("@")[0],
    email,
    phone: user.phoneVerified ? normalizePhone(user.phoneNumber) : null,
    userId: user.id,
    source: "account",
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  await logEvent(ctx, {
    customerId: created.id,
    subjectUserId: user.id,
    type: EVENT_TYPES.CUSTOMER_LINKED,
    summary: "Customer created for a new account",
    after: { userId: user.id, email },
  });
  return { customerId: created.id, linked: true };
};
