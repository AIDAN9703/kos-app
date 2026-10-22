import "server-only";

import { createHash } from "crypto";
import { and, desc, eq, inArray, isNotNull, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { db } from "@/database/db";
import {
  boats,
  bookingExpenseLines,
  bookingPricing,
  bookings,
  ownerAccountMembers,
  ownerAccounts,
  legacyOwnerPayouts as ownerPayouts,
  legacyPayments as payments,
  users,
} from "@/database/schema";
import { effectiveTotalCents } from "@/features/bookings/lib/booking-money";
import { bookingOpsService } from "@/features/bookings/services/booking-ops.service";
import { netPaidCentsSql } from "@/features/payments/payment.service";
import { UserFacingError, pgErrorCode } from "@/shared/lib/errors";
import { sendAccountEmail, sendAdminAlertEmail } from "@/shared/lib/services/email.service";
import { getStripe } from "@/shared/lib/services/stripe.service";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { AUTO_PAYOUT_DELAY_HOURS, zelleLabel } from "./owner-accounts.constants";
import { payoutSetupFrom } from "./owner-accounts.service";
import type {
  OwnerPayoutSetup,
  OwnerPayouts,
  PayoutLine,
  PayoutRecord,
} from "./owner-accounts.types";

/**
 * Paying owners. Guests pay KOS (Stripe Checkout, as always); KOS then pays
 * each owner for a charter once the trip is over. Direct deposit owners (a
 * Stripe Connect Express account they set up on Stripe's site) are paid by
 * a daily run, a day after the trip; Zelle owners by the team, who record
 * it. Every payout is an owner_payout row; booking_ops.sent_to_owner_cents
 * follows the PAID ones, and the owner gets an email for each. Trips paid
 * before the app tracked payouts are PAID rows "paid outside the app"
 * (OUTSIDE_APP, migration 0083): counted as paid, never sent or pulled
 * back, and removable like a Zelle row if recorded by mistake. Not
 * access-checked here: callers go through owner-payouts.data.ts.
 */

// ── Direct deposit (Stripe Connect Express) ─────────────────────────────────

async function accountRow(accountId: string) {
  const [row] = await db
    .select({
      id: ownerAccounts.id,
      name: ownerAccounts.name,
      kind: ownerAccounts.kind,
      contactEmail: ownerAccounts.contactEmail,
      payoutMethod: ownerAccounts.payoutMethod,
      zelleContact: ownerAccounts.zelleContact,
      stripeAccountId: ownerAccounts.stripeAccountId,
      stripePayoutsEnabled: ownerAccounts.stripePayoutsEnabled,
      stripeBankLast4: ownerAccounts.stripeBankLast4,
      isHouse: ownerAccounts.isHouse,
    })
    .from(ownerAccounts)
    .where(eq(ownerAccounts.id, accountId));
  if (!row) throw new UserFacingError("Owner not found", 404);
  return row;
}

/** The owner's Stripe account, created the first time they set up direct deposit. */
async function ensureStripeAccount(accountId: string, email: string): Promise<string> {
  const owner = await accountRow(accountId);
  if (owner.stripeAccountId) return owner.stripeAccountId;

  const account = await getStripe().accounts.create(
    {
      type: "express",
      country: "US",
      email: owner.contactEmail ?? email,
      business_type: owner.kind === "BUSINESS" ? "company" : "individual",
      // KOS charges guests and sends owners their share: transfers only.
      capabilities: { transfers: { requested: true } },
      business_profile: { product_description: "Boat charters booked through KOS Yachts" },
      // KOS releases each charter's money to their bank after the trip.
      settings: { payouts: { schedule: { interval: "manual" } } },
      metadata: { owner_account_id: accountId },
    },
    { idempotencyKey: `owner-account-${accountId}` }
  );
  // Only the first one sticks if two requests raced.
  await db
    .update(ownerAccounts)
    .set({ stripeAccountId: account.id, updatedAt: new Date() })
    .where(and(eq(ownerAccounts.id, accountId), isNull(ownerAccounts.stripeAccountId)));
  return (await accountRow(accountId)).stripeAccountId ?? account.id;
}

/** A one-time Stripe link where the owner enters their details and bank account. */
export async function stripeOnboardingLink(
  accountId: string,
  email: string,
  baseUrl: string
): Promise<string> {
  const stripeAccountId = await ensureStripeAccount(accountId, email);
  const link = await getStripe().accountLinks.create({
    account: stripeAccountId,
    type: "account_onboarding",
    refresh_url: `${baseUrl}/owner/earnings?stripe=refresh`,
    return_url: `${baseUrl}/owner/earnings?stripe=return`,
  });
  return link.url;
}

function bankLast4(account: Stripe.Account): string | null {
  const external = account.external_accounts?.data?.[0];
  return external && "last4" in external ? (external.last4 ?? null) : null;
}

type PayoutMethod = "STRIPE" | "ZELLE" | null;

/** Switching to direct deposit starts it today: charters that ended before are the team's to settle. */
const directDepositStart = (from: PayoutMethod, to: PayoutMethod) =>
  to === "STRIPE" && from !== "STRIPE" ? { directDepositSince: new Date() } : {};

/**
 * Reads where the owner's Stripe setup stands and saves it. A finished setup
 * becomes their payout method unless they chose Zelle. Their Stripe account
 * holds money until KOS releases it (manual payouts); an account made before
 * that is switched over here.
 */
export async function syncStripeAccount(accountId: string): Promise<OwnerPayoutSetup> {
  const owner = await accountRow(accountId);
  if (!owner.stripeAccountId) return payoutSetupFrom(owner);
  let account = await getStripe().accounts.retrieve(owner.stripeAccountId);
  if (account.settings?.payouts?.schedule?.interval !== "manual") {
    account = await getStripe().accounts.update(owner.stripeAccountId, {
      settings: { payouts: { schedule: { interval: "manual" } } },
    });
  }
  const ready = Boolean(account.payouts_enabled) && account.capabilities?.transfers === "active";
  const payoutMethod = ready && !owner.payoutMethod ? "STRIPE" : owner.payoutMethod;
  await db
    .update(ownerAccounts)
    .set({
      stripePayoutsEnabled: ready,
      stripeBankLast4: bankLast4(account),
      payoutMethod,
      ...directDepositStart(owner.payoutMethod, payoutMethod),
      updatedAt: new Date(),
    })
    .where(eq(ownerAccounts.id, accountId));
  return payoutSetupFrom(await accountRow(accountId));
}

/** A sign-in link to the owner's own Stripe dashboard (payout schedule, bank, tax forms). */
export async function stripeDashboardLink(accountId: string): Promise<string> {
  const owner = await accountRow(accountId);
  if (!owner.stripeAccountId) throw new UserFacingError("Direct deposit isn't set up yet.");
  return (await getStripe().accounts.createLoginLink(owner.stripeAccountId)).url;
}

export async function saveZelle(accountId: string, zelleContact: string | null): Promise<void> {
  const owner = await accountRow(accountId);
  // Without a Zelle contact, Zelle can't be how they're paid.
  const payoutMethod: PayoutMethod = zelleContact
    ? (owner.payoutMethod ?? "ZELLE")
    : owner.payoutMethod === "ZELLE"
      ? owner.stripePayoutsEnabled
        ? "STRIPE"
        : null
      : owner.payoutMethod;
  await db
    .update(ownerAccounts)
    .set({
      zelleContact,
      payoutMethod,
      ...directDepositStart(owner.payoutMethod, payoutMethod),
      updatedAt: new Date(),
    })
    .where(eq(ownerAccounts.id, accountId));
}

export async function choosePayoutMethod(
  accountId: string,
  method: "STRIPE" | "ZELLE"
): Promise<void> {
  const owner = await accountRow(accountId);
  if (method === "STRIPE" && !owner.stripePayoutsEnabled) {
    throw new UserFacingError("Finish setting up direct deposit first.");
  }
  if (method === "ZELLE" && !owner.zelleContact) {
    throw new UserFacingError("Add the email or phone your Zelle uses first.");
  }
  await db
    .update(ownerAccounts)
    .set({
      payoutMethod: method,
      ...directDepositStart(owner.payoutMethod, method),
      updatedAt: new Date(),
    })
    .where(eq(ownerAccounts.id, accountId));
}

// ── What's owed and what's paid ─────────────────────────────────────────────

/** Each charter's owner payout: its OWNER_PAYOUT lines. */
const owedByBooking = db
  .select({
    bookingId: bookingExpenseLines.bookingId,
    owedCents: sql<string>`sum(${bookingExpenseLines.amountCents})`.as("owed_cents"),
  })
  .from(bookingExpenseLines)
  .where(eq(bookingExpenseLines.category, "OWNER_PAYOUT"))
  .groupBy(bookingExpenseLines.bookingId)
  .as("owed");

/** A row's money less what was pulled back. */
const netOf = sql`${ownerPayouts.amountCents} - ${ownerPayouts.reversedCents}`;

/** The row is for whoever owns the charter now (a boat swap or move can change that). */
const forCurrentOwner = sql`${ownerPayouts.ownerAccountId} = ${bookings.ownerAccountId}`;

/**
 * Per charter: paid out (to whoever owned it then: a charter is only paid
 * once), and held in its current owner's Stripe account or still in flight
 * to them. A previous owner's held share isn't counted: it's pulled back
 * (reclaimFromPreviousOwners), so the current owner is paid instead.
 */
const sentByBooking = db
  .select({
    bookingId: ownerPayouts.bookingId,
    paidCents: sql<string>`sum(${netOf}) filter (where ${ownerPayouts.status} = 'PAID')`.as(
      "paid_cents"
    ),
    heldCents:
      sql<string>`sum(${netOf}) filter (where ${ownerPayouts.status} = 'HELD' and ${forCurrentOwner})`.as(
        "held_cents"
      ),
    pendingCents:
      sql<string>`sum(${ownerPayouts.amountCents}) filter (where ${ownerPayouts.status} = 'PENDING' and ${forCurrentOwner})`.as(
        "pending_cents"
      ),
  })
  .from(ownerPayouts)
  .innerJoin(bookings, eq(bookings.id, ownerPayouts.bookingId))
  .groupBy(ownerPayouts.bookingId)
  .as("sent");

async function payoutLines(
  accountIds: string[],
  bookingId?: string
): Promise<(PayoutLine & { ownerAccountId: string; refundedBeforeTrip: boolean })[]> {
  if (accountIds.length === 0) return [];
  const rows = await db
    .select({
      bookingId: bookings.id,
      ownerAccountId: bookings.ownerAccountId,
      boatName: boats.name,
      boatTitle: boats.displayTitle,
      timezone: boats.timezone,
      startsAt: bookings.startDateTime,
      endsAt: bookings.endDateTime,
      currency: bookingPricing.currency,
      owedCents: owedByBooking.owedCents,
      paidCents: sentByBooking.paidCents,
      heldCents: sentByBooking.heldCents,
      pendingCents: sentByBooking.pendingCents,
      payoutMethod: ownerAccounts.payoutMethod,
      stripeAccountId: ownerAccounts.stripeAccountId,
      stripePayoutsEnabled: ownerAccounts.stripePayoutsEnabled,
      isHouse: ownerAccounts.isHouse,
      directDepositSince: ownerAccounts.directDepositSince,
      // The guest (the whole party, for a multi-boat trip) got everything back,
      // the last refund came before the trip ended, nobody has cancelled it,
      // and the team hasn't changed this owner's pay since (an owner-payout
      // line's updated_at moves only when the pay changes): the pay waits for
      // the team (rule 9.3). A refund after the trip is goodwill; the owner is paid (9.7).
      refundedBeforeTrip: sql<boolean>`(
        SELECT m.net <= 0 AND m.last_refund IS NOT NULL
          AND m.last_refund < coalesce(${bookings.endDateTime}, ${bookings.startDateTime})
          -- Removing the owner's pay is a decision too: what's held comes back.
          AND EXISTS (
            SELECT 1 FROM booking_expense_line l
            WHERE l.booking_id = ${bookings.id} AND l.category = 'OWNER_PAYOUT'
          )
          AND NOT EXISTS (
            SELECT 1 FROM booking_expense_line l
            WHERE l.booking_id = ${bookings.id} AND l.category = 'OWNER_PAYOUT' AND l.updated_at > m.last_refund
          )
        FROM (
          SELECT coalesce(sum(CASE WHEN p.payment_type = 'REFUND' THEN -p.amount_cents ELSE p.amount_cents END), 0) AS net,
            max(coalesce(p.processed_at, p.created_at)) FILTER (WHERE p.payment_type = 'REFUND') AS last_refund
          FROM legacy_payment p
          WHERE p.payable_type = 'BOOKING' AND p.status = 'SUCCEEDED'
            AND p.payable_id IN (
              SELECT pb.id FROM booking pb
              WHERE pb.id = ${bookings.id}
                OR (${bookings.bookingGroupId} IS NOT NULL AND pb.booking_group_id = ${bookings.bookingGroupId})
            )
        ) m
      )`,
    })
    .from(bookings)
    .innerJoin(boats, eq(boats.id, bookings.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, bookings.ownerAccountId))
    .leftJoin(owedByBooking, eq(owedByBooking.bookingId, bookings.id))
    .leftJoin(sentByBooking, eq(sentByBooking.bookingId, bookings.id))
    .leftJoin(bookingPricing, eq(bookingPricing.bookingId, bookings.id))
    .where(
      and(
        inArray(bookings.ownerAccountId, accountIds),
        inArray(bookings.bookingStatus, ["BOOKED", "COMPLETED"]),
        sql`${bookings.startDateTime} is not null`,
        // A charter with owner pay, or one whose pay was removed while money
        // is still held for the owner (so the run can pull it back).
        sql`(${owedByBooking.owedCents} is not null or ${sentByBooking.heldCents} > 0)`,
        bookingId ? eq(bookings.id, bookingId) : undefined
      )
    )
    .orderBy(bookings.startDateTime);
  const now = Date.now();
  return rows.map((r) => {
    const startsAt = r.startsAt as Date;
    const end = (r.endsAt ?? startsAt).getTime();
    const currency = r.currency ?? "USD";
    return {
      bookingId: r.bookingId,
      ownerAccountId: r.ownerAccountId as string,
      boatName: r.boatTitle || r.boatName,
      startsAt,
      endsAt: r.endsAt,
      timezone: r.timezone,
      currency,
      owedCents: Number(r.owedCents ?? 0),
      paidCents: Number(r.paidCents ?? 0),
      heldCents: Number(r.heldCents ?? 0),
      pendingCents: Number(r.pendingCents ?? 0),
      refundedBeforeTrip: Boolean(r.refundedBeforeTrip),
      payable: end < now,
      autoPaid:
        r.payoutMethod === "STRIPE" &&
        canReceive(r) &&
        currency.toUpperCase() === "USD" &&
        r.directDepositSince != null &&
        end >= r.directDepositSince.getTime(),
    };
  });
}

/** What the owner hasn't received in their bank yet (money held in their Stripe counts as not yet). */
const unpaid = (l: PayoutLine) => l.owedCents - l.paidCents;
/** What isn't on its way to the owner at all: not paid, not held, not in flight. */
const uncovered = (l: PayoutLine) => l.owedCents - l.paidCents - l.heldCents - l.pendingCents;

export async function listPayouts(accountId: string): Promise<OwnerPayouts> {
  const [lines, history] = await Promise.all([
    payoutLines([accountId]),
    db
      .select({
        id: ownerPayouts.id,
        bookingId: ownerPayouts.bookingId,
        boatName: boats.name,
        boatTitle: boats.displayTitle,
        tripDate: bookings.startDateTime,
        amountCents: ownerPayouts.amountCents,
        reversedCents: ownerPayouts.reversedCents,
        currency: ownerPayouts.currency,
        method: ownerPayouts.method,
        status: ownerPayouts.status,
        reference: ownerPayouts.reference,
        failureReason: ownerPayouts.failureReason,
        paidAt: ownerPayouts.paidAt,
        createdAt: ownerPayouts.createdAt,
      })
      .from(ownerPayouts)
      .innerJoin(bookings, eq(bookings.id, ownerPayouts.bookingId))
      .leftJoin(boats, eq(boats.id, bookings.boatId))
      .where(eq(ownerPayouts.ownerAccountId, accountId))
      // Rows recorded together (migration 0083's history) go by when they were paid.
      .orderBy(desc(ownerPayouts.createdAt), desc(ownerPayouts.paidAt), desc(ownerPayouts.id))
      .limit(100),
  ]);
  return {
    due: lines.filter((l) => l.payable && unpaid(l) > 0),
    upcoming: lines.filter((l) => !l.payable),
    history: history.map(
      ({ boatName, boatTitle, ...h }): PayoutRecord => ({
        ...h,
        boatName: boatTitle || boatName || "Boat",
      })
    ),
  };
}

/** Owed now (trip over, not in their bank yet) per owner, for the owners list. */
export async function owedNowByAccount(): Promise<Map<string, number>> {
  const accounts = await db.select({ id: ownerAccounts.id }).from(ownerAccounts);
  const lines = await payoutLines(accounts.map((a) => a.id));
  const owed = new Map<string, number>();
  for (const line of lines) {
    const left = unpaid(line);
    if (line.payable && left > 0) {
      owed.set(line.ownerAccountId, (owed.get(line.ownerAccountId) ?? 0) + left);
    }
  }
  return owed;
}

/** Keeps the booking's ops "sent to owner" equal to what reached the owner. */
async function syncSentToOwner(bookingId: string): Promise<void> {
  const [row] = await db
    .select({
      paid: sql<string>`coalesce(sum(${netOf}) filter (where ${ownerPayouts.status} = 'PAID'), 0)`,
    })
    .from(ownerPayouts)
    .where(eq(ownerPayouts.bookingId, bookingId));
  await bookingOpsService.upsert(bookingId, { sentToOwnerCents: Number(row?.paid ?? 0) });
}

async function payableLine(accountId: string, bookingId: string) {
  const [line] = await payoutLines([accountId], bookingId);
  if (!line)
    throw new UserFacingError("That charter isn't this owner's, or has no owner payout.", 404);
  if (!line.payable) throw new UserFacingError("Owners are paid once the trip is over.");
  const left = uncovered(line);
  if (left <= 0) throw new UserFacingError("This charter is already paid (or on its way).", 409);
  return { line, left };
}

// ── Zelle (recorded by the team) ─────────────────────────────────────────────

/** Records a Zelle payment the team made for a charter. */
export async function recordZellePayout(
  accountId: string,
  params: {
    bookingId: string;
    amountCents: number;
    paidOn: Date;
    reference: string | null;
    /** Email the owner (off when catching up on payments made before). */
    notifyOwner: boolean;
  },
  userId: string
): Promise<void> {
  const { left } = await payableLine(accountId, params.bookingId);
  if (params.amountCents > left) {
    throw new UserFacingError(`That's more than is left to pay ($${(left / 100).toFixed(2)}).`);
  }
  await db.insert(ownerPayouts).values({
    ownerAccountId: accountId,
    bookingId: params.bookingId,
    amountCents: params.amountCents,
    method: "ZELLE",
    status: "PAID",
    reference: params.reference,
    paidAt: params.paidOn,
    createdByUserId: userId,
  });
  await syncSentToOwner(params.bookingId);
  if (params.notifyOwner) {
    await emailOwnerPaid({
      accountId,
      bookingId: params.bookingId,
      amountCents: params.amountCents,
      method: "ZELLE",
    });
  }
}

/**
 * Takes back a Zelle or paid-outside-the-app payout recorded by mistake.
 * Stripe payouts stay: they really went out.
 */
export async function removeZellePayout(accountId: string, payoutId: string): Promise<void> {
  const [removed] = await db
    .delete(ownerPayouts)
    .where(
      and(
        eq(ownerPayouts.id, payoutId),
        eq(ownerPayouts.ownerAccountId, accountId),
        inArray(ownerPayouts.method, ["ZELLE", "OUTSIDE_APP"])
      )
    )
    .returning({ bookingId: ownerPayouts.bookingId });
  if (!removed) {
    throw new UserFacingError(
      "Only a recorded Zelle or paid-outside-the-app payout can be removed.",
      404
    );
  }
  await syncSentToOwner(removed.bookingId);
}

// ── Moving money (Stripe Connect) ───────────────────────────────────────────

const stripeCode = (error: unknown) =>
  typeof error === "object" && error && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;

/** Why a transfer didn't go, in words the team can act on. */
function transferFailure(error: unknown): string {
  switch (stripeCode(error)) {
    case "insufficient_capabilities_for_transfer":
      return "Their direct deposit isn't ready on Stripe's side yet. Ask them to finish setting it up, or pay by Zelle.";
    case "balance_insufficient":
      return "KOS's Stripe balance doesn't have enough available. Card payments take a few days to become available; it's tried again tomorrow, or pay by Zelle.";
    default:
      return error instanceof Error ? error.message : "Stripe didn't say why.";
  }
}

/** The transfer Stripe made for this payout row, if it made one. */
async function madeTransferId(stripeAccountId: string, payoutId: string): Promise<string | null> {
  const { data } = await getStripe().transfers.list({ destination: stripeAccountId, limit: 50 });
  return data.find((t) => t.metadata?.owner_payout_id === payoutId)?.id ?? null;
}

/** Can receive direct deposit: Stripe says it's ready, and it isn't the house account. */
const canReceive = (o: {
  stripeAccountId: string | null;
  stripePayoutsEnabled: boolean;
  isHouse: boolean;
}) => Boolean(o.stripeAccountId) && o.stripePayoutsEnabled && !o.isHouse;

/** What a charter's owner payout has left that isn't paid, held for this owner or in flight to them. */
const uncoveredNow = (bookingId: string, accountId: string) => sql`(
  (SELECT coalesce(sum(${bookingExpenseLines.amountCents}), 0) FROM ${bookingExpenseLines}
    WHERE ${bookingExpenseLines.bookingId} = ${bookingId}::uuid
      AND ${bookingExpenseLines.category} = 'OWNER_PAYOUT')
  - (SELECT coalesce(sum(${netOf}) FILTER (WHERE ${ownerPayouts.status} = 'PAID'
          OR (${ownerPayouts.status} = 'HELD' AND ${ownerPayouts.ownerAccountId} = ${accountId}::uuid)), 0)
      + coalesce(sum(${ownerPayouts.amountCents}) FILTER (WHERE ${ownerPayouts.status} = 'PENDING'
          AND ${ownerPayouts.ownerAccountId} = ${accountId}::uuid), 0)
    FROM ${ownerPayouts} WHERE ${ownerPayouts.bookingId} = ${bookingId}::uuid)
)`;

/**
 * Moves money into an owner's Stripe account, where it's held until it's
 * released after the trip: from the guest's charge when they pay
 * (`sourceChargeId`), or from KOS's available balance to make up a gap.
 * The row is written first (PENDING), and only while the charter still has
 * that much uncovered, checked in the same statement: a repeat, a second
 * run or a payment landing mid-run finds nothing left to send. Stripe gets
 * an idempotency key per row. Returns false when nothing was claimed;
 * throws when Stripe refuses (row FAILED).
 */
async function transferToOwner(params: {
  accountId: string;
  stripeAccountId: string;
  line: PayoutLine;
  amountCents: number;
  sourceChargeId?: string;
  paymentId?: string;
}): Promise<boolean> {
  const { accountId, stripeAccountId, line, amountCents } = params;
  let payoutId: string;
  try {
    const { rows } = await db.execute<{ id: string }>(sql`
      INSERT INTO ${ownerPayouts} (owner_account_id, booking_id, payment_id, amount_cents, currency, method, status)
      SELECT ${accountId}::uuid, ${line.bookingId}::uuid, ${params.paymentId ?? null}::uuid,
        ${amountCents}::bigint, 'USD', 'STRIPE'::"OwnerPayoutMethod", 'PENDING'::"OwnerPayoutStatus"
      WHERE ${uncoveredNow(line.bookingId, accountId)} >= ${amountCents}::bigint
      RETURNING id`);
    if (!rows[0]) return false;
    payoutId = rows[0].id;
  } catch (error) {
    if (pgErrorCode(error) === "23505") return false;
    throw error;
  }

  let transferId: string | null = null;
  let failure = "";
  let failureCode: string | undefined;
  try {
    const transfer = await getStripe().transfers.create(
      {
        amount: amountCents,
        currency: "usd",
        destination: stripeAccountId,
        // A transfer from a charge takes the charge's transfer group.
        ...(params.sourceChargeId
          ? { source_transaction: params.sourceChargeId }
          : { transfer_group: `booking_${line.bookingId}` }),
        description: `${line.boatName}, ${formatBoatLocal(line.startsAt, line.timezone, "MMM d, yyyy")}`,
        metadata: {
          booking_id: line.bookingId,
          owner_account_id: accountId,
          owner_payout_id: payoutId,
        },
      },
      { idempotencyKey: `owner-payout-${payoutId}` }
    );
    transferId = transfer.id;
  } catch (error) {
    failure = transferFailure(error);
    failureCode = stripeCode(error);
    // A dropped connection can hide a transfer Stripe did make: look before calling it failed.
    transferId = await madeTransferId(stripeAccountId, payoutId).catch(() => null);
  }
  await db
    .update(ownerPayouts)
    .set(
      transferId
        ? { status: "HELD", stripeTransferId: transferId, updatedAt: new Date() }
        : { status: "FAILED", failureReason: failure, updatedAt: new Date() }
    )
    .where(eq(ownerPayouts.id, payoutId));
  if (!transferId) {
    // Stripe says their account can't take money: refresh it so the app stops trying.
    if (failureCode === "insufficient_capabilities_for_transfer") {
      await syncStripeAccount(accountId).catch(() => undefined);
    }
    throw new UserFacingError(`Stripe didn't send it. ${failure}`);
  }
  return true;
}

/**
 * Pulls money back from an owner's Stripe account (it's still held there):
 * newest share first, until `amountCents` is back with KOS. `whose` limits
 * it to one owner's shares, or to everyone's but one. Returns what it
 * couldn't pull back (Stripe refuses while the guest's card payment is
 * still settling; the daily run tries again).
 */
async function reverseHeld(
  bookingId: string,
  amountCents: number,
  why: string,
  whose?: { accountId: string } | { exceptAccountId: string }
): Promise<number> {
  const held = await db
    .select({
      id: ownerPayouts.id,
      transferId: ownerPayouts.stripeTransferId,
      amountCents: ownerPayouts.amountCents,
      reversedCents: ownerPayouts.reversedCents,
    })
    .from(ownerPayouts)
    .where(
      and(
        eq(ownerPayouts.bookingId, bookingId),
        eq(ownerPayouts.status, "HELD"),
        whose && "accountId" in whose ? eq(ownerPayouts.ownerAccountId, whose.accountId) : undefined,
        whose && "exceptAccountId" in whose
          ? ne(ownerPayouts.ownerAccountId, whose.exceptAccountId)
          : undefined
      )
    )
    .orderBy(desc(ownerPayouts.createdAt));
  let left = amountCents;
  for (const row of held) {
    if (left <= 0) break;
    const room = row.amountCents - row.reversedCents;
    const take = Math.min(room, left);
    if (take <= 0 || !row.transferId) continue;
    try {
      await getStripe().transfers.createReversal(
        row.transferId,
        { amount: take, metadata: { booking_id: bookingId, owner_payout_id: row.id, reason: why } },
        { idempotencyKey: `owner-reverse-${row.id}-${row.reversedCents}-${take}` }
      );
    } catch (error) {
      console.warn(`[Payouts] Couldn't pull back ${take} on ${row.id}:`, error);
      continue;
    }
    const reversed = row.reversedCents + take;
    await db
      .update(ownerPayouts)
      .set({
        reversedCents: reversed,
        status: reversed >= row.amountCents ? "REVERSED" : "HELD",
        updatedAt: new Date(),
      })
      .where(eq(ownerPayouts.id, row.id));
    left -= take;
  }
  return left;
}

/**
 * A guest paid: moves each direct deposit owner's share of these payments
 * into their Stripe account, held there until the day after the trip. The
 * share is the charter's owner payout times how much of the charter is now
 * paid, less what has already moved, so the last payment trues it up.
 * Never throws: the payment and the booking stand either way, and anything
 * missed here is made up from KOS's balance at release.
 */
export async function splitGuestPayments(paymentIds: string[]): Promise<void> {
  for (const paymentId of new Set(paymentIds)) {
    try {
      await splitOne(paymentId);
    } catch (error) {
      console.error(`[Payouts] Couldn't split payment ${paymentId}:`, error);
      await alertTeamQuietly({
        subject: "An owner's share didn't move to their Stripe",
        heading: "Owner share not moved at payment",
        lines: [
          { label: "Payment", value: paymentId },
          { label: "Why", value: error instanceof Error ? error.message : String(error) },
        ],
        note: "Nothing is lost: the guest's payment and the booking are fine. The daily run makes the owner's share up from KOS's Stripe balance when the trip is over.",
      });
    }
  }
}

async function splitOne(paymentId: string): Promise<void> {
  const [payment] = await db
    .select({
      id: payments.id,
      bookingId: payments.payableId,
      amountCents: payments.amountCents,
      intentId: payments.stripePaymentIntentId,
    })
    .from(payments)
    .where(
      and(
        eq(payments.id, paymentId),
        eq(payments.payableType, "BOOKING"),
        eq(payments.status, "SUCCEEDED"),
        sql`${payments.paymentType} <> 'REFUND'`
      )
    );
  if (!payment?.intentId) return;

  const [booking] = await db
    .select({
      ownerAccountId: bookings.ownerAccountId,
      totalCents: bookingPricing.totalAmountCents,
      serviceFeeCents: bookingPricing.serviceFeeCents,
      serviceFeeWaived: bookingPricing.serviceFeeWaived,
      netPaidCents: netPaidCentsSql(bookings.id),
    })
    .from(bookings)
    .leftJoin(bookingPricing, eq(bookingPricing.bookingId, bookings.id))
    .where(eq(bookings.id, payment.bookingId));
  if (!booking?.ownerAccountId) return;

  const owner = await accountRow(booking.ownerAccountId);
  if (owner.payoutMethod !== "STRIPE" || !canReceive(owner)) return;
  const [line] = await payoutLines([owner.id], payment.bookingId);
  if (!line || line.owedCents <= 0 || line.currency.toUpperCase() !== "USD") return;

  const total = effectiveTotalCents({
    totalAmountCents: booking.totalCents != null ? Number(booking.totalCents) : null,
    serviceFeeCents: booking.serviceFeeCents != null ? Number(booking.serviceFeeCents) : null,
    serviceFeeWaived: booking.serviceFeeWaived ?? false,
  });
  const share = total > 0 ? Math.min(1, Number(booking.netPaidCents) / total) : 1;
  const due =
    Math.round(line.owedCents * share) - (line.paidCents + line.heldCents + line.pendingCents);
  // A transfer from a charge can't be more than the charge.
  const amount = Math.min(due, Number(payment.amountCents));
  if (amount <= 0) return;

  const intent = await getStripe().paymentIntents.retrieve(payment.intentId);
  const chargeId =
    typeof intent.latest_charge === "string" ? intent.latest_charge : intent.latest_charge?.id;
  if (!chargeId) return;
  await transferToOwner({
    accountId: owner.id,
    stripeAccountId: owner.stripeAccountId as string,
    line,
    amountCents: amount,
    sourceChargeId: chargeId,
    paymentId: payment.id,
  });
}

/**
 * A charter was cancelled: pulls every share still held in the owner's
 * Stripe account back to KOS (the guest's refund comes out of KOS's
 * balance). Money already released to the owner's bank can't be pulled
 * back here, so the team hears about it. Never throws.
 */
export async function reverseForCancelledBooking(bookingId: string): Promise<void> {
  try {
    const rows = await db
      .select({
        status: ownerPayouts.status,
        method: ownerPayouts.method,
        netCents: sql<string>`${netOf}`,
      })
      .from(ownerPayouts)
      .where(eq(ownerPayouts.bookingId, bookingId));
    const heldCents = rows
      .filter((r) => r.status === "HELD")
      .reduce((n, r) => n + Number(r.netCents), 0);
    const releasedCents = rows
      .filter((r) => r.status === "PAID" && r.method === "STRIPE")
      .reduce((n, r) => n + Number(r.netCents), 0);
    const stuck = heldCents > 0 ? await reverseHeld(bookingId, heldCents, "Charter cancelled") : 0;
    if (stuck > 0 || releasedCents > 0) {
      await alertTeamQuietly({
        subject: "A cancelled charter still has money with its owner",
        heading: "Owner money to recover",
        lines: [
          { label: "Still held (tried again daily)", value: stuck > 0 ? money(stuck) : null },
          {
            label: "Already in their bank",
            value: releasedCents > 0 ? money(releasedCents) : null,
          },
        ],
        bookingId,
        note: "Held money is pulled back automatically once Stripe allows it. Money already deposited has to be settled with the owner directly.",
      });
    }
  } catch (error) {
    console.error(`[Payouts] Couldn't pull back the owner's share on ${bookingId}:`, error);
  }
}

/**
 * Charters moved to another owner (a boat swap, or boats moved with their
 * charters): pulls back what's held for whoever owned them before, so the
 * new owner is paid instead (from the guest's next payment, or made up at
 * release). Never throws; the daily run retries what Stripe refused.
 */
export async function reclaimFromPreviousOwners(bookingIds: string[]): Promise<void> {
  if (bookingIds.length === 0) return;
  try {
    const rows = await db
      .select({
        bookingId: ownerPayouts.bookingId,
        ownerAccountId: bookings.ownerAccountId,
        cents: sql<string>`sum(${netOf})`,
      })
      .from(ownerPayouts)
      .innerJoin(bookings, eq(bookings.id, ownerPayouts.bookingId))
      .where(
        and(
          inArray(ownerPayouts.bookingId, bookingIds),
          eq(ownerPayouts.status, "HELD"),
          sql`not (${forCurrentOwner})`
        )
      )
      .groupBy(ownerPayouts.bookingId, bookings.ownerAccountId);
    let stuck = 0;
    for (const row of rows) {
      if (!row.ownerAccountId) continue;
      stuck += await reverseHeld(row.bookingId, Number(row.cents), "Charter moved to another owner", {
        exceptAccountId: row.ownerAccountId,
      });
    }
    if (stuck > 0) {
      await alertTeamQuietly({
        subject: "A moved charter's money is still with its old owner",
        heading: "Owner money to pull back",
        lines: [{ label: "Still held (tried again daily)", value: money(stuck) }],
        bookingId: rows[0]?.bookingId ?? null,
        note: "The charter now belongs to another owner. Stripe wouldn't pull the old owner's share back yet (the guest's payment may still be settling); the daily run keeps trying.",
      });
    }
  } catch (error) {
    console.error(`[Payouts] Couldn't pull back previous owners' shares:`, error);
  }
}

// ── The daily run ───────────────────────────────────────────────────────────

/** Owners that can receive direct deposit (method chosen or not: held money still goes out). */
function stripeReadyAccounts() {
  return db
    .select({
      id: ownerAccounts.id,
      name: ownerAccounts.name,
      payoutMethod: ownerAccounts.payoutMethod,
      stripeAccountId: ownerAccounts.stripeAccountId,
    })
    .from(ownerAccounts)
    .where(
      and(
        eq(ownerAccounts.stripePayoutsEnabled, true),
        isNotNull(ownerAccounts.stripeAccountId),
        eq(ownerAccounts.isHouse, false)
      )
    );
}

/**
 * What the daily run would have to send from KOS's own Stripe balance:
 * direct deposit owed that guests' card payments didn't cover (paid another
 * way, or the payout went up after booking), now and in the next `days`.
 */
export async function directDepositOutlook(
  days = 14,
  now = new Date()
): Promise<{ dueNowCents: number; comingCents: number }> {
  const ready = (await stripeReadyAccounts()).filter((a) => a.payoutMethod === "STRIPE");
  const lines = await payoutLines(ready.map((a) => a.id));
  const horizon = now.getTime() + days * 864e5;
  let dueNowCents = 0;
  let comingCents = 0;
  for (const line of lines) {
    const gap = uncovered(line);
    // The run holds these for the team (refunded in full before the trip).
    if (gap <= 0 || !line.autoPaid || line.refundedBeforeTrip) continue;
    const end = (line.endsAt ?? line.startsAt).getTime();
    if (end <= now.getTime()) dueNowCents += gap;
    else if (end <= horizon) comingCents += gap;
  }
  return { dueNowCents, comingCents };
}

export type PayoutRun = {
  released: number;
  releasedCents: number;
  madeUpCents: number;
  waiting: number;
  failed: number;
};

/** A transfer still PENDING after this long was cut off before its row was saved. */
const STUCK_TRANSFER_MS = 30 * 60 * 1000;

type Problem = {
  owner: string;
  line: { bookingId: string; boatName: string; startsAt: Date; timezone: string | null } | null;
  why: string;
};

/**
 * The daily run, for charters that ended at least AUTO_PAYOUT_DELAY_HOURS
 * ago, for owners on direct deposit:
 * 1. makes up what guest payments didn't cover, from KOS's available
 *    balance, for charters that ended after the owner set up direct
 *    deposit (or pulls back the excess if the payout went down);
 * 2. releases what's held in each owner's Stripe account to their bank, one
 *    deposit per owner per run, and emails them.
 * First it settles transfers that were cut off mid-way, and retries pulling
 * back shares that aren't owed any more (cancelled, or moved to another
 * owner). Safe to run twice at once: a transfer is only written while
 * there's still a gap, and the same rows give the same deposit. The team
 * hears about anything that waited or failed; it's all tried again tomorrow.
 */
export async function runDailyPayouts(now = new Date()): Promise<PayoutRun> {
  const run: PayoutRun = { released: 0, releasedCents: 0, madeUpCents: 0, waiting: 0, failed: 0 };
  const problems: Problem[] = [];
  await settleStuckTransfers(now);
  await retryReclaims();

  const accounts = await stripeReadyAccounts();
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const cutoff = now.getTime() - AUTO_PAYOUT_DELAY_HOURS * 36e5;
  for (const stranded of await heldForPausedOwners(new Date(cutoff), accounts.map((a) => a.id))) {
    problems.push({
      owner: stranded.owner,
      line: stranded,
      why: `${money(stranded.cents)} is held in their Stripe account, but Stripe has paused their payouts until they update their details. Ask them to open their Stripe dashboard (Earnings → Stripe dashboard); it goes to their bank on the next run after that.`,
    });
  }
  const lines = (await payoutLines(accounts.map((a) => a.id))).filter(
    (l) =>
      (l.endsAt ?? l.startsAt).getTime() <= cutoff &&
      l.pendingCents === 0 &&
      // Still owed, or more is held for the owner than they're owed now.
      (unpaid(l) > 0 || (l.heldCents > 0 && uncovered(l) < 0)) &&
      l.currency.toUpperCase() === "USD"
  );

  let available: number | null = null;
  const releasing = new Map<string, { bookingIds: string[] }>();
  for (const line of lines) {
    const owner = byId.get(line.ownerAccountId)!;
    if (line.refundedBeforeTrip) {
      run.waiting += 1;
      problems.push({
        owner: owner.name,
        line,
        why: "The guest was refunded in full before the trip, but it's still booked, so nothing was sent or released. If the trip is off, cancel it in the app (that pulls back what's held). If the owner should still be paid, set what they get on the trip, and the next run follows that.",
      });
      continue;
    }
    const gap = uncovered(line);
    if (gap > 0 && line.autoPaid) {
      available ??= await kosAvailableCents();
      if (gap > available) {
        run.waiting += 1;
        problems.push({
          owner: owner.name,
          line,
          why: `${money(gap)} waiting for KOS's Stripe balance to cover it`,
        });
      } else {
        try {
          if (
            await transferToOwner({
              accountId: owner.id,
              stripeAccountId: owner.stripeAccountId as string,
              line,
              amountCents: gap,
            })
          ) {
            available -= gap;
            run.madeUpCents += gap;
          }
        } catch (error) {
          run.failed += 1;
          problems.push({
            owner: owner.name,
            line,
            why: error instanceof Error ? error.message : String(error),
          });
        }
      }
    } else if (gap < 0) {
      // Only held money can come back; anything already paid stays paid.
      const stuck = await reverseHeld(line.bookingId, Math.min(-gap, line.heldCents), "Owner payout lowered", {
        accountId: owner.id,
      });
      if (stuck > 0) {
        // Releasing now would send the excess to their bank too.
        problems.push({
          owner: owner.name,
          line,
          why: `Their payout went down, but Stripe wouldn't pull back the extra ${money(stuck)} yet, so nothing was released for this charter.`,
        });
        continue;
      }
    }
    const entry = releasing.get(owner.id) ?? { bookingIds: [] };
    entry.bookingIds.push(line.bookingId);
    releasing.set(owner.id, entry);
  }

  for (const [accountId, { bookingIds }] of releasing) {
    const owner = byId.get(accountId)!;
    const held = await db
      .select({
        id: ownerPayouts.id,
        netCents: sql<string>`${netOf}`,
        updatedAt: ownerPayouts.updatedAt,
      })
      .from(ownerPayouts)
      .where(
        and(
          inArray(ownerPayouts.bookingId, bookingIds),
          eq(ownerPayouts.ownerAccountId, accountId),
          eq(ownerPayouts.status, "HELD")
        )
      )
      .orderBy(ownerPayouts.id);
    const total = held.reduce((n, r) => n + Number(r.netCents), 0);
    if (total <= 0) continue;
    // The same rows as they stand give the same key, so two runs at once get
    // one deposit; a row that changed since (pulled back, or put back after
    // a failed deposit) gives a new one.
    const releaseKey = createHash("sha256")
      .update(held.map((r) => `${r.id}:${r.netCents}:${r.updatedAt.getTime()}`).join(","))
      .digest("hex")
      .slice(0, 32);
    const stripeAccount = owner.stripeAccountId as string;
    try {
      const payout =
        (await depositAlreadyMade(stripeAccount, releaseKey)) ??
        (await getStripe().payouts.create(
          {
            amount: total,
            currency: "usd",
            statement_descriptor: "KOS YACHTS",
            description: `KOS Yachts: ${bookingIds.length} ${bookingIds.length === 1 ? "charter" : "charters"}`,
            metadata: { owner_account_id: accountId, release_key: releaseKey },
          },
          { stripeAccount, idempotencyKey: `owner-release-${releaseKey}` }
        ));
      const paidAt = new Date();
      // Only the rows this run marked paid get synced and emailed, so a
      // second run at once doesn't email the owner twice.
      const marked = await db
        .update(ownerPayouts)
        .set({ status: "PAID", stripePayoutId: payout.id, paidAt, updatedAt: paidAt })
        .where(
          and(
            inArray(
              ownerPayouts.id,
              held.map((r) => r.id)
            ),
            eq(ownerPayouts.status, "HELD")
          )
        )
        .returning({
          bookingId: ownerPayouts.bookingId,
          amountCents: ownerPayouts.amountCents,
          reversedCents: ownerPayouts.reversedCents,
        });
      const perBooking = new Map<string, number>();
      for (const r of marked)
        perBooking.set(
          r.bookingId,
          (perBooking.get(r.bookingId) ?? 0) + Number(r.amountCents) - Number(r.reversedCents)
        );
      for (const [bookingId, cents] of perBooking) {
        await syncSentToOwner(bookingId);
        await emailOwnerPaid({ accountId, bookingId, amountCents: cents, method: "STRIPE" });
        run.releasedCents += cents;
      }
      run.released += perBooking.size;
    } catch (error) {
      // The guest's card payment is still settling in their Stripe account: tomorrow, quietly.
      if (stripeCode(error) === "balance_insufficient") continue;
      run.failed += 1;
      problems.push({
        owner: owner.name,
        line: null,
        why: `Release of ${money(total)} to their bank failed: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  if (problems.length > 0) {
    await alertTeamQuietly({
      subject: `${problems.length} owner ${problems.length === 1 ? "payout needs" : "payouts need"} a look`,
      heading: "Owner payouts need a look",
      lines: problems.map(({ owner, line, why }) => ({
        label: owner,
        value: line ? `${line.boatName}, ${tripDay(line)}\n${why}` : why,
      })),
      bookingId: problems.find((p) => p.line)?.line?.bookingId ?? null,
      note: "Everything is tried again on tomorrow's run. Details are on the owner's page under Payouts.",
    });
  }
  return run;
}

/** KOS's own Stripe balance available to send now (USD cents). */
async function kosAvailableCents(): Promise<number> {
  const balance = await getStripe().balance.retrieve();
  return balance.available.filter((b) => b.currency === "usd").reduce((n, b) => n + b.amount, 0);
}

/** A deposit Stripe already made for exactly these rows (a run cut off before saving it). */
async function depositAlreadyMade(
  stripeAccount: string,
  releaseKey: string
): Promise<Stripe.Payout | null> {
  const { data } = await getStripe().payouts.list({ limit: 20 }, { stripeAccount });
  return (
    data.find(
      (p) =>
        p.metadata?.release_key === releaseKey && p.status !== "failed" && p.status !== "canceled"
    ) ?? null
  );
}

/**
 * Transfers cut off before their row was saved (a crash, a dropped
 * connection) stay PENDING and would block the charter: settle each from
 * what Stripe actually did.
 */
async function settleStuckTransfers(now: Date): Promise<void> {
  const stuck = await db
    .select({ id: ownerPayouts.id, stripeAccountId: ownerAccounts.stripeAccountId })
    .from(ownerPayouts)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, ownerPayouts.ownerAccountId))
    .where(
      and(
        eq(ownerPayouts.status, "PENDING"),
        lt(ownerPayouts.createdAt, new Date(now.getTime() - STUCK_TRANSFER_MS))
      )
    );
  for (const row of stuck) {
    let transferId: string | null = null;
    if (row.stripeAccountId) {
      try {
        transferId = await madeTransferId(row.stripeAccountId, row.id);
      } catch {
        continue; // Stripe didn't answer: next run.
      }
    }
    await db
      .update(ownerPayouts)
      .set(
        transferId
          ? { status: "HELD", stripeTransferId: transferId, updatedAt: new Date() }
          : {
              status: "FAILED",
              failureReason: "Stopped before Stripe confirmed; nothing was sent.",
              updatedAt: new Date(),
            }
      )
      .where(and(eq(ownerPayouts.id, row.id), eq(ownerPayouts.status, "PENDING")));
  }
}

/**
 * Shares held that aren't owed any more, where Stripe said "not yet"
 * before: on cancelled charters, and previous owners' on charters that
 * moved to another owner. Try again.
 */
async function retryReclaims(): Promise<void> {
  const rows = await db
    .selectDistinct({
      bookingId: ownerPayouts.bookingId,
      bookingStatus: bookings.bookingStatus,
      ownerAccountId: bookings.ownerAccountId,
    })
    .from(ownerPayouts)
    .innerJoin(bookings, eq(bookings.id, ownerPayouts.bookingId))
    .where(
      and(
        eq(ownerPayouts.status, "HELD"),
        or(eq(bookings.bookingStatus, "CANCELLED"), sql`not (${forCurrentOwner})`)
      )
    );
  for (const row of rows) {
    const cancelled = row.bookingStatus === "CANCELLED" || !row.ownerAccountId;
    const whose = cancelled ? undefined : { exceptAccountId: row.ownerAccountId as string };
    const [held] = await db
      .select({ cents: sql<string>`coalesce(sum(${netOf}), 0)` })
      .from(ownerPayouts)
      .where(
        and(
          eq(ownerPayouts.bookingId, row.bookingId),
          eq(ownerPayouts.status, "HELD"),
          whose ? ne(ownerPayouts.ownerAccountId, whose.exceptAccountId) : undefined
        )
      );
    await reverseHeld(
      row.bookingId,
      Number(held?.cents ?? 0),
      cancelled ? "Charter cancelled" : "Charter moved to another owner",
      whose
    ).catch(() => undefined);
  }
}

/**
 * Money held for trips that are over, for owners Stripe has stopped paying
 * out to (it wants more details from them): it can't reach their bank, so
 * the team hears about it every run until it can.
 */
async function heldForPausedOwners(endedBefore: Date, readyAccountIds: string[]) {
  const rows = await db
    .select({
      owner: ownerAccounts.name,
      bookingId: ownerPayouts.bookingId,
      boatName: boats.name,
      boatTitle: boats.displayTitle,
      startsAt: bookings.startDateTime,
      timezone: boats.timezone,
      cents: sql<string>`sum(${netOf})`,
    })
    .from(ownerPayouts)
    .innerJoin(bookings, eq(bookings.id, ownerPayouts.bookingId))
    .innerJoin(boats, eq(boats.id, bookings.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, ownerPayouts.ownerAccountId))
    .where(
      and(
        eq(ownerPayouts.status, "HELD"),
        forCurrentOwner,
        ne(bookings.bookingStatus, "CANCELLED"),
        lt(sql`coalesce(${bookings.endDateTime}, ${bookings.startDateTime})`, endedBefore),
        readyAccountIds.length > 0 ? notInArray(ownerPayouts.ownerAccountId, readyAccountIds) : undefined
      )
    )
    .groupBy(
      ownerAccounts.name,
      ownerPayouts.bookingId,
      boats.name,
      boats.displayTitle,
      bookings.startDateTime,
      boats.timezone
    );
  return rows
    .filter((r) => r.startsAt)
    .map((r) => ({
      owner: r.owner,
      bookingId: r.bookingId,
      boatName: r.boatTitle || r.boatName,
      startsAt: r.startsAt as Date,
      timezone: r.timezone,
      cents: Number(r.cents),
    }));
}

// ── Stripe's news about connected accounts (webhook) ────────────────────────

/** account.updated: re-read the owner's setup from Stripe. */
export async function syncByStripeAccount(stripeAccountId: string): Promise<void> {
  const [owner] = await db
    .select({ id: ownerAccounts.id })
    .from(ownerAccounts)
    .where(eq(ownerAccounts.stripeAccountId, stripeAccountId));
  if (!owner) {
    console.warn(`[Connect] ${stripeAccountId} isn't an owner's account; ignored`);
    return;
  }
  await syncStripeAccount(owner.id);
}

/** account.application.deauthorized: KOS can't pay into it any more. */
export async function disconnectStripeAccount(stripeAccountId: string): Promise<void> {
  await db
    .update(ownerAccounts)
    .set({ stripePayoutsEnabled: false, updatedAt: new Date() })
    .where(eq(ownerAccounts.stripeAccountId, stripeAccountId));
}

/**
 * payout.failed: Stripe couldn't move an owner's money on to their bank, and
 * it's back in their Stripe balance. Its rows go back to held, so the next
 * daily run deposits them again (Stripe doesn't retry a manual payout).
 */
export async function handleBankPayoutFailed(
  stripeAccountId: string,
  payout: Stripe.Payout
): Promise<void> {
  const [owner] = await db
    .select({ name: ownerAccounts.name })
    .from(ownerAccounts)
    .where(eq(ownerAccounts.stripeAccountId, stripeAccountId));
  const putBack = await db
    .update(ownerPayouts)
    .set({ status: "HELD", stripePayoutId: null, paidAt: null, updatedAt: new Date() })
    .where(and(eq(ownerPayouts.stripePayoutId, payout.id), eq(ownerPayouts.status, "PAID")))
    .returning({ bookingId: ownerPayouts.bookingId });
  for (const bookingId of new Set(putBack.map((r) => r.bookingId))) {
    await syncSentToOwner(bookingId);
  }
  await alertTeamQuietly({
    subject: `Stripe couldn't deposit an owner's payout${owner ? `: ${owner.name}` : ""}`,
    heading: "An owner's bank deposit failed",
    lines: [
      { label: "Owner", value: owner?.name ?? stripeAccountId },
      { label: "Amount", value: money(payout.amount, payout.currency.toUpperCase()) },
      { label: "Why", value: payout.failure_message ?? payout.failure_code ?? null },
    ],
    note: "The money is back in their Stripe balance, and their earnings show it as not paid yet. Ask them to check their bank details in their Stripe dashboard (Earnings → Stripe dashboard); the daily run deposits it again after that.",
  });
}

// ── Telling people ──────────────────────────────────────────────────────────

const money = (cents: number, currency = "USD") => formatCentsAsCurrency(cents, { currency });
const tripDay = (l: { startsAt: Date; timezone: string | null }) =>
  formatBoatLocal(l.startsAt, l.timezone, "EEE, MMM d");

/** Off the production deployment, mail goes only to Resend's test inboxes. */
const mailIsLive = process.env.VERCEL_ENV
  ? process.env.VERCEL_ENV === "production"
  : process.env.NODE_ENV === "production";
const mayEmail = (to: string) => mailIsLive || to.toLowerCase().endsWith("@resend.dev");

async function alertTeamQuietly(params: Parameters<typeof sendAdminAlertEmail>[0]) {
  if (!mailIsLive) {
    console.info(`[dev] Team alert not sent: ${params.subject}`, params.lines);
    return;
  }
  await sendAdminAlertEmail(params);
}

/** The account's Owners (Managers don't see money), else its contact email. */
async function ownerRecipients(
  accountId: string
): Promise<{ email: string; name: string | null }[]> {
  const owners = await db
    .select({ email: users.email, name: users.firstName })
    .from(ownerAccountMembers)
    .innerJoin(users, eq(users.id, ownerAccountMembers.userId))
    .where(
      and(eq(ownerAccountMembers.ownerAccountId, accountId), eq(ownerAccountMembers.role, "OWNER"))
    );
  if (owners.length > 0) return owners;
  const [account] = await db
    .select({ email: ownerAccounts.contactEmail })
    .from(ownerAccounts)
    .where(eq(ownerAccounts.id, accountId));
  return account?.email ? [{ email: account.email, name: null }] : [];
}

/** Emails the owner that money went out for a charter. Never throws: the payout already happened. */
async function emailOwnerPaid(params: {
  accountId: string;
  bookingId: string;
  amountCents: number;
  method: "STRIPE" | "ZELLE";
}): Promise<void> {
  try {
    const [p] = await db
      .select({
        accountId: ownerAccounts.id,
        currency: bookingPricing.currency,
        boatName: boats.name,
        boatTitle: boats.displayTitle,
        timezone: boats.timezone,
        startsAt: bookings.startDateTime,
        zelleContact: ownerAccounts.zelleContact,
        bankLast4: ownerAccounts.stripeBankLast4,
      })
      .from(bookings)
      .innerJoin(boats, eq(boats.id, bookings.boatId))
      .innerJoin(ownerAccounts, eq(ownerAccounts.id, params.accountId))
      .leftJoin(bookingPricing, eq(bookingPricing.bookingId, bookings.id))
      .where(eq(bookings.id, params.bookingId));
    if (!p?.startsAt) return;
    const amount = money(params.amountCents, p.currency ?? "USD");
    const method = params.method;
    const trip = `${p.boatTitle || p.boatName}, ${tripDay({ startsAt: p.startsAt, timezone: p.timezone })}`;
    const how =
      method === "STRIPE"
        ? p.bankLast4
          ? `by direct deposit to your bank ending in ${p.bankLast4}`
          : "by direct deposit"
        : p.zelleContact
          ? `by Zelle to ${zelleLabel(p.zelleContact)}`
          : "by Zelle";

    for (const to of await ownerRecipients(p.accountId)) {
      if (!mayEmail(to.email)) {
        console.info(`[dev] Payout email to ${to.email} not sent: ${amount} for ${trip}`);
        continue;
      }
      await sendAccountEmail({
        to: to.email,
        name: to.name,
        subject: `KOS sent you ${amount}`,
        previewText: `For ${trip}.`,
        lead: `KOS sent you ${amount} for ${trip}, ${how}.`,
        buttonLabel: "See your earnings",
        url: `${getBaseUrl()}/owner/earnings`,
        footnote:
          method === "STRIPE"
            ? "Bank deposits usually land in 1 to 2 business days; your Stripe dashboard (from Earnings) shows it. Questions? Call or text (305) 521-8877."
            : "Zelle usually arrives within minutes. Don't see it? Call or text (305) 521-8877.",
      });
    }
  } catch (error) {
    console.error("[Payouts] Owner payout email failed:", error);
  }
}
