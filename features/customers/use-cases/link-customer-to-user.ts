import { logEvent } from "@/features/history/log";
import { hasCustomerEventWith } from "@/features/history/queries/events.reads";
import { updateStripeCustomerEmailFlow } from "@/features/payments/use-cases/update-stripe-customer-email.flow";
import {
  isRelayAddress,
  loginEmailToFollow,
  normalizeEmail,
  normalizePhone,
} from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import type { CustomerRow } from "../customer.types";
import * as customerReads from "../queries/customers.reads";
import * as customerWrites from "../queries/customers.writes";
import { joinListRecord } from "./join-list-record";
import { loginDetailsFromCustomer } from "./login-details-from-customer";

/**
 * A linked customer's email follows their login's once it's confirmed
 * (SCHEMA-REVIEW 4.5, loginEmailToFollow): a new address is only ever
 * confirmed by a code its owner typed into their own signed-in account, so
 * it's theirs. Every trip email, pay link, receipt and reminder reads
 * customer.email, and Stripe's customer gets it after COMMIT.
 *
 * Someone who has the address only on the mailing list is the same person:
 * their two records become one (joinListRecord). When another guest already
 * has it, nothing is copied or merged: a note goes on this customer's
 * timeline for staff, once per address (every sign-in runs this).
 */
async function followLoginEmail(
  ctx: Ctx,
  mine: CustomerRow,
  user: customerReads.UserContact | null
): Promise<void> {
  const email = loginEmailToFollow(user);
  if (!user || !email || normalizeEmail(mine.email) === email) return;

  // The email's lock before the row's, the order every customer write takes them in.
  await customerWrites.lockContactKey(ctx.tx, `email:${email}`);
  const customer = await customerWrites.lockCustomer(ctx.tx, mine.id);
  // Re-check under the locks: a sign-in a moment ago may have copied it
  // already, or the login may have changed again since it was read (two
  // quick changes): the newer address's own run copies that one, and an
  // older one never lands over it.
  const login = await customerReads.getUserContact(ctx.tx, user.id);
  if (loginEmailToFollow(login) !== email) return;
  if (customer.userId !== user.id || normalizeEmail(customer.email) === email) return;
  const old = customer.email;

  const join = await joinListRecord(ctx, customer, email);
  if (join.address === "TAKEN") {
    const holder = await customerReads.findCustomerByEmail(ctx.tx, email);
    const noted = await hasCustomerEventWith(ctx.tx, {
      customerId: customer.id,
      type: EVENT_TYPES.CUSTOMER_EMAIL_CLASH,
      field: "loginEmail",
      value: email,
    });
    if (noted) return;
    const stillGoes = old ? `trip emails still go to ${old}` : "trip emails have no address";
    await logEvent(ctx, {
      customerId: customer.id,
      subjectUserId: user.id,
      type: EVENT_TYPES.CUSTOMER_EMAIL_CLASH,
      summary: `Their login email changed to ${email}, but another guest record already uses it, so ${stillGoes}. Staff: sort it out by hand.`,
      data: { loginEmail: email, email: old, otherCustomerId: holder?.id },
    });
    return;
  }

  await customerWrites.updateCustomer(ctx.tx, customer.id, {
    ...(join.address === "JOINED" ? join.patch : {}),
    email,
    updatedAt: ctx.now,
  });
  await logEvent(ctx, {
    customerId: customer.id,
    subjectUserId: user.id,
    type: EVENT_TYPES.CUSTOMER_UPDATED,
    summary: `Email updated to match their login: ${old ?? "none"} → ${email}`,
    before: { email: old },
    after: { email },
  });
  const stripeCustomerId = customer.stripeCustomerId;
  if (stripeCustomerId) {
    ctx.after(() =>
      updateStripeCustomerEmailFlow({ customerId: customer.id, stripeCustomerId, email })
    );
  }
}

/**
 * A verified email links the unlinked customer with that email, or creates one
 * if there is none (source 'account'). It never relinks a customer that
 * belongs to another user, and never makes a broker their own client (their
 * broker link is cleared). Idempotent: a user who already has a customer gets
 * it back with `linked: false`, its email following their confirmed login
 * email (followLoginEmail). Either way a login with no name or phone takes
 * the record's (loginDetailsFromCustomer), so a guest the team already knows
 * isn't asked for them. Called from the Better Auth hooks (SYSTEM) and from
 * assertMyTrip (the guest, for themselves only).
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
  if (existing) {
    const login = await customerReads.getUserContact(ctx.tx, input.userId);
    await followLoginEmail(ctx, existing, login);
    if (login) await loginDetailsFromCustomer(ctx, login, existing);
    return { customerId: existing.id, linked: false };
  }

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
    // A broker is never their own client: their own guest record goes back to KOS.
    const own = customer.brokerId ? await customerReads.getOwnBrokerRecord(ctx.tx, user.id) : null;
    const unlink = own !== null && own.id === customer.brokerId;
    await customerWrites.updateCustomer(ctx.tx, customer.id, {
      userId: user.id,
      // A verified phone fills a blank one; nothing is overwritten.
      ...(customer.phone === null && user.phoneVerified && normalizePhone(user.phoneNumber)
        ? { phone: normalizePhone(user.phoneNumber) }
        : {}),
      ...(unlink ? { brokerId: null } : {}),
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
    await loginDetailsFromCustomer(ctx, user, customer);
    if (unlink) {
      await logEvent(ctx, {
        customerId: customer.id,
        type: EVENT_TYPES.CUSTOMER_BROKER_SET,
        summary: `KOS's guest, no longer ${own.name}'s client: a broker can't be their own client`,
        before: { brokerId: own.id },
        after: { brokerId: null },
      });
    }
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
