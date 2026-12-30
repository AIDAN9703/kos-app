import { getCustomer } from "@/features/customers/queries/customers.reads";
import { firstName } from "@/features/reports/domain/needs-you";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { diffDays } from "@/shared/domain/local-time";
import { BOOKED_STAGES } from "@/shared/domain/values";
import { RuleError, StageError, type RuleViolation } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import { guestChannelProblems } from "../domain/guest-channels";
import { lockTrip } from "../queries/trips.writes";
import {
  assertVisible,
  emailData,
  moneyNow,
  queueGuestMessage,
  requireStaff,
  tripEvent,
} from "./trip-helpers";

/**
 * Send the balance link (PORTALS 6.1 g, 9.3's gold button): the guest is
 * sent their trip link to pay what's left, by email and, with their
 * consent, by text. It's the balance reminder the job sends, sent now:
 * guest.balance_reminder before the due date, guest.balance_due on it and
 * after it (then "due today"). Each press is its own message
 * (balance_link:<trip>:<event>) and a trip.balance_link_sent event. (The job
 * still writes to a guest whose bank payment covers part of the balance; by
 * hand nothing goes out until that payment lands.)
 *
 * Needs trip:send. Only a booked trip with something left to pay and no bank
 * payment still clearing: nothing can be paid online until that lands. A channel that can't
 * reach the guest is refused (guestChannelProblems): a text to a guest who
 * hasn't agreed to texts would be skipped when it sends.
 */
export const sendBalanceLink: UseCase<
  { tripId: string; email: boolean; sms: boolean },
  { balanceCents: number }
> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["send"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  if (!BOOKED_STAGES.includes(trip.stage)) {
    throw new StageError(
      trip.stage,
      trip.stage,
      "Only a booked trip has a balance to pay: send the quote instead."
    );
  }
  const { money, today } = await moneyNow(ctx, trip.id);
  const to = await emailData(ctx, trip.id);

  const v: RuleViolation[] = [];
  if (money.balanceCents <= 0) {
    v.push({ code: "NO_BALANCE", message: "Nothing is left to pay.", hard: true });
  } else if (money.clearingCents > 0) {
    // Nothing can be paid online while a bank payment is clearing (tripMoney offers no
    // option), so there is no pay link to send, whether it covers the balance or part of it.
    v.push({
      code: "PAYMENT_CLEARING",
      message:
        money.clearingCents >= money.balanceCents
          ? "A bank payment that covers the balance is still clearing."
          : "A bank payment is still clearing on this trip. The guest can pay the rest online once it lands.",
      hard: true,
    });
  }
  if (!input.email && !input.sms) {
    v.push({ code: "NO_CHANNEL", message: "Pick email or text.", hard: true });
  }
  // A text that can't reach them (no consent, or a STOP) is refused, not logged as sent (14.1).
  const customer = await getCustomer(ctx.tx, trip.customerId);
  v.push(
    ...guestChannelProblems(input, {
      name: to.customerName,
      email: to.customerEmail,
      phone: to.customerPhone,
      smsConsentAt: customer?.smsConsentAt ?? null,
      smsOptedOutAt: customer?.smsOptedOutAt ?? null,
    })
  );
  if (v.length > 0) throw new RuleError(v);

  const channels = [input.email ? "email" : null, input.sms ? "text" : null].filter(Boolean);
  const eventId = await tripEvent(ctx, trip.id, {
    type: EVENT_TYPES.BALANCE_LINK_SENT,
    summary: `Pay link sent to ${firstName(to.customerName)} by ${channels.join(" and ")}: ${formatCents(money.balanceCents)}`,
    data: {
      email: input.email,
      sms: input.sms,
      balanceCents: money.balanceCents,
      dueDate: money.dueDate,
    },
  });

  const due = money.dueDate;
  const common = {
    dedupeKey: `balance_link:${trip.id}:${eventId}`,
    trip: to,
    customerId: trip.customerId,
    email: input.email,
    sms: input.sms,
  };
  if (due !== null && diffDays(due, today) > 0) {
    queueGuestMessage(ctx, {
      ...common,
      template: "guest.balance_reminder",
      data: { trip: to, dueDate: due },
    });
  } else {
    // Due today, or already late: either way it's due now.
    queueGuestMessage(ctx, {
      ...common,
      template: "guest.balance_due",
      data: { trip: to, dueDate: today },
    });
  }
  return { balanceCents: money.balanceCents };
};
