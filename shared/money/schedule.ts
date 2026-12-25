import { addDays, type LocalDate } from "@/shared/domain/local-time";
import { BOOKED_STAGES, type CheckoutOption, type TripStage } from "@/shared/domain/values";
import { assertCents, mulBps } from "./cents";
import type { Bps, Cents, ScheduleFacts } from "./types";

/** min(total, round(total × depositBps / 10000)), and never below 0. */
export function depositCents(totalCents: Cents, depositBps: Bps): Cents {
  assertCents(totalCents, "totalCents");
  if (totalCents <= 0) return 0;
  return Math.min(totalCents, mulBps(totalCents, depositBps));
}

/**
 * When the balance is due: the staff override, else the first boat's local
 * start date less balanceDueDays. Calendar arithmetic on local dates, so a
 * DST change in between moves nothing. Null while the trip has no boat.
 */
export function balanceDueDate(s: ScheduleFacts): LocalDate | null {
  if (s.balanceDueOn !== null) return s.balanceDueOn;
  if (s.firstStartLocalDate === null) return null;
  return addDays(s.firstStartLocalDate, -s.balanceDueDays);
}

/** True from the due date on. With no due date the trip is never inside the window. */
function fromDueDate(dueDate: LocalDate | null, today: LocalDate): boolean {
  return dueDate !== null && today >= dueDate;
}

/**
 * What must be paid to reserve (rule 8.1): the deposit before the due date,
 * the whole total from the due date on. Nothing for a total of 0: a comped
 * trip is reserved only by "pay later".
 *
 * `today` is the day the rule is judged on. A checkout can settle after the
 * due date though it was opened before it (a bank debit clearing, a card paid
 * at 23:59 and fulfilled after midnight). To honour the deposit it asked for,
 * a caller settling a payment passes the region-local date the payment was
 * created (the checkout opened), not the day it settled.
 */
export function requiredToReserveCents(i: {
  totalCents: Cents;
  depositBps: Bps;
  dueDate: LocalDate | null;
  today: LocalDate;
}): Cents {
  if (i.totalCents <= 0) return 0;
  return fromDueDate(i.dueDate, i.today) ? i.totalCents : depositCents(i.totalCents, i.depositBps);
}

/**
 * What the guest can pay now:
 * - QUOTED before the due date: DEPOSIT (what's left of it) and FULL. The
 *   deposit is left out when it would be the whole amount anyway.
 * - QUOTED from the due date: FULL.
 * - RESERVED, CONFIRMED, COMPLETED: BALANCE.
 * - REQUESTED, LOST, CANCELLED: nothing.
 * An option for 0 or less is never offered.
 */
export function checkoutOptions(i: {
  stage: TripStage;
  totalCents: Cents;
  paidCents: Cents;
  depositBps: Bps;
  dueDate: LocalDate | null;
  today: LocalDate;
}): { option: CheckoutOption; amountCents: Cents }[] {
  const rest = i.totalCents - i.paidCents;
  if (rest <= 0) return [];
  if (BOOKED_STAGES.includes(i.stage)) return [{ option: "BALANCE", amountCents: rest }];
  if (i.stage !== "QUOTED") return [];
  const full = { option: "FULL" as const, amountCents: rest };
  if (fromDueDate(i.dueDate, i.today)) return [full];
  const deposit = depositCents(i.totalCents, i.depositBps) - i.paidCents;
  return deposit > 0 && deposit < rest
    ? [{ option: "DEPOSIT", amountCents: deposit }, full]
    : [full];
}

/**
 * What's left is on its way: a bank payment that covers the balance is
 * clearing. It takes days, and the guest has done their part: nobody reminds
 * them, calls it overdue or asks them to pay again.
 */
export function balanceIsClearing(i: { balanceCents: Cents; clearingCents: Cents }): boolean {
  return i.balanceCents > 0 && i.clearingCents >= i.balanceCents;
}

/**
 * The balance is late: a booked trip (Reserved, Confirmed or Completed) still
 * owes money after its due date, isn't on "pay later", and no bank payment
 * that covers it is clearing.
 */
export function isOverdue(i: {
  dueDate: LocalDate | null;
  today: LocalDate;
  balanceCents: Cents;
  clearingCents: Cents;
  payLater: boolean;
  stage: TripStage;
}): boolean {
  return (
    i.dueDate !== null &&
    i.today > i.dueDate &&
    i.balanceCents > 0 &&
    !balanceIsClearing(i) &&
    !i.payLater &&
    BOOKED_STAGES.includes(i.stage)
  );
}

/** The reminder goes daysBefore the due date, and again on the day (rule 8.1). */
export function reminderDates(
  dueDate: LocalDate,
  daysBefore: number
): { reminder: LocalDate; due: LocalDate } {
  return { reminder: addDays(dueDate, -daysBefore), due: dueDate };
}
