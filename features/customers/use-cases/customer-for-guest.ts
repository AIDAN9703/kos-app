import { logEvent } from "@/features/history/log";
import { isRelayAddress, normalizeEmail, normalizePhone } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import type { CustomerRow } from "../customer.types";
import * as customerReads from "../queries/customers.reads";
import * as customerWrites from "../queries/customers.writes";
import { linkCustomerToUser } from "./link-customer-to-user";

const VERIFY_EMAIL = {
  code: "EMAIL_NOT_VERIFIED",
  message: "Verify your email to book.",
  hard: true,
} as const;

/**
 * The signed-in guest's customer, for booking and paying (rule 2.2): by
 * user_id; else linked or created by verified email (linkCustomerToUser).
 *
 * Booking needs a verified email (Risk 25: a customer links only through a
 * verified email). A customer made for an unverified one would carry that
 * email with the user on it, and staff who later book for that email would
 * match it: whoever signed up first with a stranger's email would see and pay
 * that person's trips. Code and Google sign-ins arrive verified; a password or
 * texted-code sign-up verifies first (RuleError "Verify your email to book").
 *
 * What's left to create here is a verified account whose email no customer can
 * take: a marketplace relay address, set apart as relay_email and never
 * matched on.
 */
export const customerForGuest: UseCase<{ userId: string }, CustomerRow> = async (ctx, input) => {
  if (ctx.actor.kind === "GUEST" && ctx.actor.userId !== input.userId) {
    throw new AccessDenied(undefined, 403);
  }
  const mine = await customerReads.findCustomerByUser(ctx.tx, input.userId);
  if (mine) return mine;

  const link = await linkCustomerToUser(ctx, input);
  if (link.customerId) {
    const linked = await customerReads.getCustomer(ctx.tx, link.customerId);
    if (linked) return linked;
  }

  const user = await customerReads.getUserContact(ctx.tx, input.userId);
  if (!user) throw new AccessDenied("Sign in to book.", 401);
  const email = normalizeEmail(user.email);
  if (!email) throw new AccessDenied("Sign in to book.", 401);
  if (!user.emailVerified) throw new RuleError([VERIFY_EMAIL]);

  await customerWrites.lockContactKey(ctx.tx, `email:${email}`);
  // Re-check under the lock: a request a moment ago may have created it.
  const raced = await customerReads.findCustomerByUser(ctx.tx, input.userId);
  if (raced) return raced;
  const relay = isRelayAddress(email);
  if (!relay) {
    // linkCustomerToUser left it: another account's customer has this email.
    const holder = await customerReads.findCustomerByEmail(ctx.tx, email);
    if (holder) {
      throw new RuleError([
        {
          code: "EMAIL_ON_ANOTHER_ACCOUNT",
          message: "Your email is on another account. Contact us and we'll sort it out.",
          hard: true,
        },
      ]);
    }
  }

  const phone = user.phoneVerified ? normalizePhone(user.phoneNumber) : null;
  const created = await customerWrites.insertCustomer(ctx.tx, {
    name: user.name.trim() || email.split("@")[0],
    email: relay ? null : email,
    relayEmail: relay ? email : null,
    phone,
    userId: user.id,
    source: "account",
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  await logEvent(ctx, {
    customerId: created.id,
    subjectUserId: user.id,
    type: EVENT_TYPES.CUSTOMER_LINKED,
    summary: "Customer created for a guest booking",
    after: { userId: user.id, email: created.email, relayEmail: created.relayEmail, phone },
  });
  return created;
};
