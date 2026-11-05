import { logEvent } from "@/features/history/log";
import {
  isFollowableAddress,
  isRelayAddress,
  loginEmailToFollow,
  normalizeEmail,
  normalizePhone,
  phoneDigits,
} from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, InvalidFields } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import type { CustomerRow, NewCustomer } from "../customer.types";
import * as customerReads from "../queries/customers.reads";
import * as customerWrites from "../queries/customers.writes";
import { brokerOf, refuseOthersGuests } from "./broker-clients";

type DetailsPatch = Partial<
  Pick<CustomerRow, "name" | "email" | "phone" | "company" | "notes" | "socialHandle">
>;

function blankToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** The patch as stored: trimmed, email lowercased, phone in E.164 when it parses. */
function cleanPatch(patch: DetailsPatch): Partial<NewCustomer> {
  const clean: Partial<NewCustomer> = {};
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (!name) throw new InvalidFields({ name: ["A customer needs a name."] });
    clean.name = name;
  }
  if (patch.email !== undefined) {
    const email = normalizeEmail(patch.email);
    if (email && isRelayAddress(email)) {
      throw new InvalidFields({
        email: ["That's a marketplace relay address. It can't be a customer's email."],
      });
    }
    clean.email = email;
  }
  if (patch.phone !== undefined) {
    const raw = blankToNull(patch.phone);
    const phone = normalizePhone(raw);
    if (raw && !phone)
      throw new InvalidFields({ phone: ["That doesn't look like a phone number."] });
    clean.phone = phone;
  }
  if (patch.company !== undefined) clean.company = blankToNull(patch.company);
  if (patch.notes !== undefined) clean.notes = blankToNull(patch.notes);
  if (patch.socialHandle !== undefined) clean.socialHandle = blankToNull(patch.socialHandle);
  return clean;
}

/**
 * A linked customer's email follows their login's (SCHEMA-REVIEW 4.5): the
 * next sign-in would put the login's confirmed email back over any other, so
 * staff change the email they sign in with instead (the person page's Email
 * row does), and it moves here once they confirm it with a code. Allowed: the
 * login's own confirmed email (what that sign-in would do), and anything when
 * the login is a marketplace relay or stand-in address, which is never copied.
 */
async function refuseUnfollowedEmail(
  ctx: Ctx,
  userId: string,
  email: string | null
): Promise<void> {
  const login = await customerReads.getUserContact(ctx.tx, userId);
  const loginEmail = normalizeEmail(login?.email);
  if (!loginEmail || !isFollowableAddress(loginEmail)) return;
  const followed = loginEmailToFollow(login);
  if (followed !== null && email === followed) return;
  throw new InvalidFields({
    email: ["Their email follows the email they sign in with. Change that one instead."],
  });
}

/**
 * Staff edit a customer's details (customer:edit). Logged with before and
 * after. A broker edits only their own client, when the client has no login
 * of their own (then it's the team's); anyone else's is "not found", and an
 * email or a phone that is anyone's but their own clients' is the team's
 * (refuseOthersGuests, as Add client refuses it).
 */
export const updateCustomerDetails: UseCase<
  { customerId: string; patch: DetailsPatch },
  void
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { customer: ["edit"] });
  const clean = cleanPatch(input.patch);
  // The email's lock before the row's, the order findOrCreateCustomer and
  // linkCustomerToUser take them in, so an edit and a form can't deadlock.
  if (clean.email) await customerWrites.lockContactKey(ctx.tx, `email:${clean.email}`);
  const customer = await customerWrites.lockCustomer(ctx.tx, input.customerId);
  const broker = brokerOf(ctx.actor);
  if (
    broker &&
    !(await customerReads.clientIdsOf(ctx.tx, broker, [customer.id])).has(customer.id)
  ) {
    throw new AccessDenied("That customer doesn't exist.", 404);
  }
  if (broker && customer.userId !== null) {
    throw new AccessDenied("Only the KOS team can change this guest.");
  }

  const changed = (Object.keys(clean) as (keyof typeof clean)[]).filter(
    (key) => (customer[key as keyof CustomerRow] ?? null) !== (clean[key] ?? null)
  );
  if (changed.length === 0) return;

  if (broker && (changed.includes("email") || changed.includes("phone"))) {
    const contact = {
      email: changed.includes("email") ? (clean.email ?? null) : null,
      digits: changed.includes("phone") ? phoneDigits(clean.phone) : null,
    };
    await refuseOthersGuests(ctx.tx, broker, contact, customer.id);
  }

  if (changed.includes("email") && customer.userId !== null) {
    await refuseUnfollowedEmail(ctx, customer.userId, clean.email ?? null);
  }
  if (changed.includes("email") && clean.email) {
    const holder = await customerReads.findCustomerByEmail(ctx.tx, clean.email);
    if (holder && holder.id !== customer.id) {
      throw new ConflictError("Another customer already has that email.");
    }
  }

  const before = Object.fromEntries(
    changed.map((k) => [k, customer[k as keyof CustomerRow] ?? null])
  );
  const after = Object.fromEntries(changed.map((k) => [k, clean[k] ?? null]));
  await customerWrites.updateCustomer(ctx.tx, customer.id, { ...after, updatedAt: ctx.now });
  await logEvent(ctx, {
    customerId: customer.id,
    type: EVENT_TYPES.CUSTOMER_UPDATED,
    summary: `Customer details changed: ${changed.join(", ")}`,
    before,
    after,
  });
};
