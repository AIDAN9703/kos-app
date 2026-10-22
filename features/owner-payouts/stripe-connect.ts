import Stripe from "stripe";
import { getStripe } from "@/shared/lib/services/stripe.service";
import { getBaseUrl } from "@/shared/lib/utils/base-url";

/**
 * Stripe Connect for owner payouts (moved from owner-payouts.service.ts, keyed
 * by trip boat). Guests pay KOS; each owner has a Stripe Express account that
 * KOS moves their share into (a transfer, held there), then releases to their
 * bank after the trip (a manual payout on their account). Thin wrappers only:
 * no database here. Every money call carries an idempotency key made from our
 * own row, so a retry never moves money twice.
 */

const stripeCode = (error: unknown): string | undefined =>
  typeof error === "object" && error && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : "Stripe didn't say why.";

/**
 * Stripe said no for good (an invalid request, such as
 * insufficient_capabilities_for_transfer or balance_insufficient, or a card,
 * permission or key error): nothing was made. Anything else (the network, a
 * timeout, Stripe failing on its side, a rate limit) may still have made it.
 */
function isRefusal(error: unknown): boolean {
  return (
    error instanceof Stripe.errors.StripeInvalidRequestError ||
    error instanceof Stripe.errors.StripeCardError ||
    error instanceof Stripe.errors.StripePermissionError ||
    error instanceof Stripe.errors.StripeAuthenticationError
  );
}

/** Our clock and Stripe's may differ a little: a lookup starts this much earlier. */
const CLOCK_SKEW_S = 15 * 60;

/**
 * The owner's Express account, created the first time they set up direct
 * deposit: transfers only, payouts released by KOS (manual schedule). The
 * idempotency key is the owner account, so two clicks make one account.
 */
export async function createConnectedAccount(p: {
  ownerAccountId: string;
  email: string;
  business: boolean;
}): Promise<string> {
  const account = await getStripe().accounts.create(
    {
      type: "express",
      country: "US",
      email: p.email,
      business_type: p.business ? "company" : "individual",
      // KOS charges guests and sends owners their share: transfers only.
      capabilities: { transfers: { requested: true } },
      business_profile: { product_description: "Boat charters booked through KOS Yachts" },
      // KOS releases each charter's money to their bank after the trip.
      settings: { payouts: { schedule: { interval: "manual" } } },
      metadata: { owner_account_id: p.ownerAccountId },
    },
    { idempotencyKey: `owner-account-${p.ownerAccountId}` }
  );
  return account.id;
}

/** A one-time Stripe link where the owner enters their details and bank account. */
export async function stripeOnboardingLink(
  stripeAccountId: string,
  returnPath: string
): Promise<string> {
  const base = `${getBaseUrl()}${returnPath}`;
  const join = base.includes("?") ? "&" : "?";
  const link = await getStripe().accountLinks.create({
    account: stripeAccountId,
    type: "account_onboarding",
    refresh_url: `${base}${join}stripe=refresh`,
    return_url: `${base}${join}stripe=return`,
  });
  return link.url;
}

/** A sign-in link to the owner's own Stripe dashboard (payout schedule, bank, tax forms). */
export async function stripeDashboardLink(accountId: string): Promise<string> {
  return (await getStripe().accounts.createLoginLink(accountId)).url;
}

/**
 * The owner's Stripe account. Their account holds money until KOS releases
 * it (manual payouts); an account made before that is switched over here.
 */
export async function retrieveAccount(stripeAccountId: string): Promise<Stripe.Account> {
  const account = await getStripe().accounts.retrieve(stripeAccountId);
  if (account.settings?.payouts?.schedule?.interval === "manual") return account;
  return getStripe().accounts.update(stripeAccountId, {
    settings: { payouts: { schedule: { interval: "manual" } } },
  });
}

/** Why a transfer didn't go, in words the team can act on. */
function transferFailure(error: unknown): string {
  switch (stripeCode(error)) {
    case "insufficient_capabilities_for_transfer":
      return "Their direct deposit isn't ready on Stripe's side yet. Ask them to finish setting it up, or pay by Zelle.";
    case "balance_insufficient":
      return "KOS's Stripe balance doesn't have enough available. Card payments take a few days to become available; it's tried again tomorrow, or pay by Zelle.";
    default:
      return messageOf(error);
  }
}

/**
 * The transfer Stripe made for this payout row, if it made one: every
 * transfer KOS made since `createdSince` (the row's creation, less a margin),
 * all pages, matched by metadata owner_payout_id. Throws when Stripe doesn't
 * answer, so a caller never mistakes "unknown" for "none".
 */
export async function findTransferForPayout(
  payoutId: string,
  createdSince: Date
): Promise<string | null> {
  const gte = Math.floor(createdSince.getTime() / 1000) - CLOCK_SKEW_S;
  for await (const transfer of getStripe().transfers.list({ created: { gte }, limit: 100 })) {
    if (transfer.metadata?.owner_payout_id === payoutId) return transfer.id;
  }
  return null;
}

/**
 * Moves money into an owner's Stripe account, where it's held until it's
 * released after the trip: from the guest's charge (`sourceChargeId`), or
 * from KOS's available balance to make up a gap. Idempotency key
 * owner-payout-<payoutId>. Never throws. Three outcomes:
 * - `transferId`: Stripe made it.
 * - `failure`: Stripe refused it for good; nothing was sent.
 * - `unknown`: no clear answer (a dropped connection, a timeout, Stripe
 *   failing on its side), and the transfer wasn't found either. It may still
 *   have been made, so the caller leaves its row PENDING and the daily run
 *   settles it from what Stripe actually did.
 */
export async function createTransfer(p: {
  payoutId: string;
  amountCents: number;
  destination: string;
  sourceChargeId?: string;
  tripBoatId: string;
  description: string;
}): Promise<{ transferId: string | null; failure: string | null; code?: string; unknown?: true }> {
  const startedAt = new Date();
  let stripe: Stripe;
  try {
    stripe = getStripe();
  } catch (error) {
    // No client, so no request: nothing was sent.
    return { transferId: null, failure: messageOf(error) };
  }
  try {
    const transfer = await stripe.transfers.create(
      {
        amount: p.amountCents,
        currency: "usd",
        destination: p.destination,
        // A transfer from a charge takes the charge's transfer group.
        ...(p.sourceChargeId
          ? { source_transaction: p.sourceChargeId }
          : { transfer_group: `trip_boat_${p.tripBoatId}` }),
        description: p.description,
        metadata: { trip_boat_id: p.tripBoatId, owner_payout_id: p.payoutId },
      },
      { idempotencyKey: `owner-payout-${p.payoutId}` }
    );
    return { transferId: transfer.id, failure: null };
  } catch (error) {
    if (isRefusal(error)) {
      return { transferId: null, failure: transferFailure(error), code: stripeCode(error) };
    }
    console.warn(`[Payouts] No clear answer from Stripe for transfer ${p.payoutId}:`, error);
    const made = await findTransferForPayout(p.payoutId, startedAt).catch(() => null);
    if (made) return { transferId: made, failure: null };
    return { transferId: null, failure: null, unknown: true };
  }
}

/**
 * Pulls `cents` back from a held transfer. Idempotency key
 * owner-reverse-<payoutId>-<reversedSoFar>: two attempts worked out from the
 * same recorded state share it, so the second one replays the first (same
 * amount) or is refused (another amount) instead of pulling back twice.
 * Returns how much of the transfer Stripe now says is reversed in all (the
 * caller records that, so a replay is never counted twice), or null when
 * Stripe refused or didn't answer (the guest's card payment may still be
 * settling, or another attempt holds the key; the daily run tries again from
 * fresh numbers). Never throws.
 */
export async function reverseTransfer(p: {
  payoutId: string;
  transferId: string;
  reversedSoFar: number;
  cents: number;
  why: string;
}): Promise<number | null> {
  try {
    const reversal = await getStripe().transfers.createReversal(
      p.transferId,
      {
        amount: p.cents,
        metadata: { owner_payout_id: p.payoutId, reason: p.why },
        expand: ["transfer"],
      },
      { idempotencyKey: `owner-reverse-${p.payoutId}-${p.reversedSoFar}` }
    );
    const transfer = reversal.transfer;
    if (transfer && typeof transfer === "object") return transfer.amount_reversed;
    return (await getStripe().transfers.retrieve(p.transferId)).amount_reversed;
  } catch (error) {
    console.warn(`[Payouts] Couldn't pull back ${p.cents} on ${p.payoutId}:`, error);
    return null;
  }
}

/**
 * Releases what's held in the owner's Stripe balance to their bank:
 * payouts.create on their account, idempotency key owner-release-<releaseKey>.
 * A deposit Stripe already made for exactly these rows (a run cut off before
 * saving it) is returned instead of a second one. Never throws; `code` is
 * Stripe's error code (balance_insufficient: the money is still settling).
 */
export async function releaseToBank(p: {
  stripeAccount: string;
  amountCents: number;
  releaseKey: string;
  description: string;
}): Promise<{ payoutId: string } | { failure: string; code?: string }> {
  try {
    const stripe = getStripe();
    const { data } = await stripe.payouts.list({ limit: 20 }, { stripeAccount: p.stripeAccount });
    const made = data.find(
      (x) =>
        x.metadata?.release_key === p.releaseKey && x.status !== "failed" && x.status !== "canceled"
    );
    if (made) return { payoutId: made.id };
    const payout = await stripe.payouts.create(
      {
        amount: p.amountCents,
        currency: "usd",
        statement_descriptor: "KOS YACHTS",
        description: p.description,
        metadata: { release_key: p.releaseKey },
      },
      { stripeAccount: p.stripeAccount, idempotencyKey: `owner-release-${p.releaseKey}` }
    );
    return { payoutId: payout.id };
  } catch (error) {
    return { failure: messageOf(error), code: stripeCode(error) };
  }
}

/** KOS's own Stripe balance available to send now (USD cents). */
export async function kosAvailableCents(): Promise<number> {
  const balance = await getStripe().balance.retrieve();
  return balance.available.filter((b) => b.currency === "usd").reduce((n, b) => n + b.amount, 0);
}

/** The last four digits of the bank Stripe pays the owner, when Stripe shares it. */
export function bankLast4(account: Stripe.Account): string | null {
  const external = account.external_accounts?.data?.[0];
  return external && "last4" in external ? (external.last4 ?? null) : null;
}

/** Stripe can send this account money and pay it out: transfers active and payouts enabled. */
export function accountReady(account: Stripe.Account): boolean {
  return Boolean(account.payouts_enabled) && account.capabilities?.transfers === "active";
}
