import { holdTripDates } from "@/features/availability/use-cases/hold-trip-dates";
import { insertPendingStripePayment } from "@/features/payments/queries/payments.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { RULES } from "@/shared/domain/policy";
import type { CheckoutOption } from "@/shared/domain/values";
import { RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import type { GuestTripInput } from "../trip.types";
import { createGuestTrip } from "./new-trip";
import { moneyNow, tripEvent } from "./trip-helpers";

const MINUTE_MS = 60_000;
const OPTION_LABELS: Record<CheckoutOption, string> = {
  DEPOSIT: "deposit",
  FULL: "full payment",
  BALANCE: "balance",
};

/**
 * Internal (startInstantBookFlow, 4.4): a hidden QUOTED trip priced from rates,
 * its CHECKOUT_HOLD and a PENDING payment. A taken slot fails it all.
 *
 * GUEST. The boat's rules are hard, Instant Book ones included (the boat
 * takes Instant Book, has a rate for the length, and a non-house boat has an
 * owner net), and an imported clash refuses. The hold lasts the checkout's
 * life plus the grace (35 minutes; attachCheckoutSession may stretch it). The
 * option must be one the schedule offers today (rule 8.2: the same deposit
 * and due date as any trip). The guest's code and the total they were shown
 * are checked with it (createGuestTrip): Stripe opens for that total or not at
 * all. An abandoned checkout's trip is deleted, which gives the code's use back.
 *
 * The payment row records the customer's Stripe customer id when they have
 * one; a first-time guest has none yet (ensureStripeCustomerFlow runs after
 * this transaction, 4.4 step 2).
 */
export const createInstantBookTrip: UseCase<
  GuestTripInput & { option: CheckoutOption },
  { tripId: string; paymentId: string; amountCents: number }
> = async (ctx, input) => {
  const made = await createGuestTrip(ctx, input, {
    stage: "QUOTED",
    bookedVia: "INSTANT_BOOK",
    instantBook: true,
    checkAvailability: false,
  });
  if (!made.priced) {
    throw new RuleError([
      {
        code: "NO_RATE",
        message: `${made.boat.name} has no price for a trip of this length.`,
        hard: true,
      },
    ]);
  }
  await holdTripDates(ctx, {
    tripId: made.tripId,
    kind: "CHECKOUT_HOLD",
    expiresAt: new Date(
      ctx.now.getTime() + (RULES.checkoutHoldMinutes + RULES.checkoutGraceMinutes) * MINUTE_MS
    ),
    imports: "refuse",
  });
  const { money } = await moneyNow(ctx, made.tripId);
  const offered = money.options.find((o) => o.option === input.option);
  if (!offered) {
    throw new RuleError([
      {
        code: "OPTION_UNAVAILABLE",
        message:
          input.option === "DEPOSIT"
            ? "This trip is paid in full up front."
            : "That way to pay isn't available for this trip.",
        hard: true,
      },
    ]);
  }
  const payment = await insertPendingStripePayment(ctx.tx, {
    tripId: made.tripId,
    amountCents: offered.amountCents,
    option: input.option,
    stripeCustomerId: made.customer.stripeCustomerId,
    createdAt: ctx.now,
  });
  await tripEvent(ctx, made.tripId, {
    type: EVENT_TYPES.CHECKOUT_STARTED,
    summary: `Checkout started: ${OPTION_LABELS[input.option]} of ${formatCents(offered.amountCents)}`,
    after: { option: input.option, amountCents: offered.amountCents, totalCents: money.totalCents },
    data: { paymentId: payment.id },
  });
  return { tripId: made.tripId, paymentId: payment.id, amountCents: offered.amountCents };
};
