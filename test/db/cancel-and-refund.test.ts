import { describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/database/client";
import { refunds, tripLines } from "@/database/schema";
import { fulfillCheckoutFlow } from "@/features/payments/use-cases/fulfill-checkout.flow";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { loadOneTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { cancelAndRefundFlow } from "@/features/trips/use-cases/cancel-and-refund.flow";
import { setOwnerPay } from "@/features/trips/use-cases/set-owner-pay";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { RuleError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { keptCents, paidCents, payoutHold, tripTotalCents } from "@/shared/money";
import {
  DEPOSIT_CENTS,
  eventsOf,
  makeBoat,
  makeGuest,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  openCheckout,
  outside,
  payCheckoutSession,
  TOTAL_CENTS,
  tripBoatsOf,
  tripRow,
  unique,
} from "./setup";

const BALANCE_CENTS = TOTAL_CENTS - DEPOSIT_CENTS;

/** KOS-1042's shape: the deposit by card, then the balance by Zelle. */
async function paidByCardAndZelle() {
  const staff = await makeStaff(["admin", "superadmin"]);
  const guest = await makeGuest();
  const boat = await makeBoat();
  const trip = await makeQuotedTrip(staff.actor, boat.boatId);
  const { sessionId, paymentId: cardId } = await openCheckout(trip.tripId, guest.actor, "DEPOSIT");
  payCheckoutSession(sessionId);
  expect(await fulfillCheckoutFlow(sessionId, "return")).toMatchObject({ kind: "recorded" });
  const zelle = await runUseCase(
    recordManualPayment,
    {
      tripId: trip.tripId,
      amountCents: BALANCE_CENTS,
      method: "ZELLE",
      receivedAt: new Date(),
      reference: "8841",
      idempotencyKey: unique("zelle"),
    },
    staff.actor as StaffActor
  );
  expect(await money(trip.tripId)).toEqual({ totalCents: TOTAL_CENTS, paidCents: TOTAL_CENTS });
  return { staff, trip, cardId, zelleId: zelle.paymentId };
}

async function money(tripId: string) {
  const facts = await loadOneTripMoneyFacts(db, tripId);
  if (!facts) throw new Error(`No money facts for ${tripId}`);
  return { totalCents: tripTotalCents(facts.lines), paidCents: paidCents(facts) };
}

async function refundsOf(paymentIds: string[]) {
  return db.select().from(refunds).where(inArray(refunds.paymentId, paymentIds));
}

async function creditsOf(tripId: string) {
  return (await db.select().from(tripLines).where(eq(tripLines.tripId, tripId)))
    .filter((l) => l.kind === "REFUND_CREDIT")
    .map((l) => l.amountCents)
    .sort((a, b) => a - b);
}

/**
 * PORTALS 6.1 j: one Cancel and refund dialog. The trip is cancelled and one
 * refund amount is split across the payments, card first; the card part goes
 * back through Stripe, and a Zelle part is recorded only once staff say they
 * sent it. Each part lowers the price, as a cancellation refund does.
 */
describe("Cancel and refund", () => {
  it("cancels, refunds the card through Stripe and leaves the Zelle part pending, to send", async () => {
    const { staff, trip, cardId, zelleId } = await paidByCardAndZelle();

    const done = await cancelAndRefundFlow(
      {
        tripId: trip.tripId,
        reason: "GUEST",
        note: "Family emergency",
        notifyGuest: true,
        refundCents: TOTAL_CENTS,
        sentPaymentIds: [],
        idempotencyKey: unique("cancel"),
      },
      staff.actor as StaffActor
    );
    expect(done).toMatchObject({
      stripeCents: DEPOSIT_CENTS,
      recordedCents: 0,
      toSend: [{ paymentId: zelleId, amountCents: BALANCE_CENTS, method: "Zelle" }],
      problems: [],
    });

    expect(await tripRow(trip.tripId)).toMatchObject({ stage: "CANCELLED", cancelReason: "GUEST" });
    const rows = await refundsOf([cardId, zelleId]);
    const byPayment = (id: string) => rows.find((r) => r.paymentId === id);
    expect([cardId, zelleId].map((id) => [byPayment(id)?.amountCents, byPayment(id)?.status, byPayment(id)?.reason])).toEqual([
      [DEPOSIT_CENTS, "SUCCEEDED", "CANCELLATION"],
      // The Zelle part is a pending refund until staff Mark sent it (Money > To pay).
      [BALANCE_CENTS, "PENDING", "CANCELLATION"],
    ]);
    expect(byPayment(zelleId)?.refundedAt).toBeNull();
    expect(done.toSend[0].refundId).toBe(byPayment(zelleId)?.id);
    expect(outside.stripeCalls.filter((c) => c.startsWith("refunds.create"))).toHaveLength(1);
    // Both parts lower the price; the Zelle part still counts as paid until it's sent, but never as kept.
    expect(await creditsOf(trip.tripId)).toEqual([-DEPOSIT_CENTS, -BALANCE_CENTS].sort((a, b) => a - b));
    expect(await money(trip.tripId)).toEqual({
      totalCents: TOTAL_CENTS - DEPOSIT_CENTS - BALANCE_CENTS,
      paidCents: BALANCE_CENTS,
    });
    const facts = await loadOneTripMoneyFacts(db, trip.tripId);
    expect(facts && keptCents(facts)).toBe(0);

    // The cancellation says what's left to send, and the guest hears about both.
    const [cancelled] = (await eventsOf(trip.tripId, EVENT_TYPES.STAGE_CHANGED)).filter(
      (e) => (e.after as { stage?: string } | null)?.stage === "CANCELLED"
    );
    expect(cancelled.summary).toContain("to send back by Zelle");
    expect(await messagesKeyed(`trip_cancelled:${trip.tripId}`)).toHaveLength(1);
    expect(await messagesKeyed(`refund_issued:${byPayment(cardId)?.id}`)).toHaveLength(1);
    // Nothing is said about the Zelle part until it's marked sent.
    expect(await messagesKeyed(`refund_issued:${byPayment(zelleId)?.id}`)).toHaveLength(0);
  });

  it("records a Zelle part staff already sent back, so everything is refunded", async () => {
    const { staff, trip, cardId, zelleId } = await paidByCardAndZelle();

    const done = await cancelAndRefundFlow(
      {
        tripId: trip.tripId,
        reason: "WEATHER",
        notifyGuest: false,
        refundCents: TOTAL_CENTS,
        sentPaymentIds: [zelleId],
        idempotencyKey: unique("cancel"),
      },
      staff.actor as StaffActor
    );
    expect(done).toMatchObject({ stripeCents: DEPOSIT_CENTS, recordedCents: BALANCE_CENTS, toSend: [] });
    const rows = await refundsOf([cardId, zelleId]);
    expect(rows.map((r) => r.status).sort()).toEqual(["SUCCEEDED", "SUCCEEDED"]);
    expect(await creditsOf(trip.tripId)).toEqual([-DEPOSIT_CENTS, -BALANCE_CENTS].sort((a, b) => a - b));
    expect(await money(trip.tripId)).toEqual({ totalCents: 0, paidCents: 0 });
    // Nobody was told: notifyGuest was off.
    expect(await messagesKeyed(`trip_cancelled:${trip.tripId}`)).toEqual([]);
  });

  it("takes part of it back from the card alone, keeping the rest", async () => {
    const { staff, trip, cardId, zelleId } = await paidByCardAndZelle();
    await cancelAndRefundFlow(
      {
        tripId: trip.tripId,
        reason: "GUEST",
        notifyGuest: false,
        refundCents: 20_000,
        sentPaymentIds: [],
        idempotencyKey: unique("cancel"),
      },
      staff.actor as StaffActor
    );
    const rows = await refundsOf([cardId, zelleId]);
    expect(rows.map((r) => [r.paymentId, r.amountCents])).toEqual([[cardId, 20_000]]);
    expect(await money(trip.tripId)).toEqual({ totalCents: TOTAL_CENTS - 20_000, paidCents: TOTAL_CENTS - 20_000 });
  });

  it("refuses more than the payments can give back, and cancels nothing", async () => {
    const { staff, trip, cardId, zelleId } = await paidByCardAndZelle();
    await expect(
      cancelAndRefundFlow(
        {
          tripId: trip.tripId,
          reason: "GUEST",
          notifyGuest: true,
          refundCents: TOTAL_CENTS + 1,
          sentPaymentIds: [],
          idempotencyKey: unique("cancel"),
        },
        staff.actor as StaffActor
      )
    ).rejects.toBeInstanceOf(RuleError);
    expect((await tripRow(trip.tripId))?.stage).not.toBe("CANCELLED");
    expect(await refundsOf([cardId, zelleId])).toEqual([]);
  });

  it("still cancels when Stripe refuses the card part, and says why", async () => {
    const { staff, trip, cardId } = await paidByCardAndZelle();
    outside.refundAnswers.push({ failure: "Charge ch_test has already been refunded." });
    const done = await cancelAndRefundFlow(
      {
        tripId: trip.tripId,
        reason: "BOAT",
        notifyGuest: true,
        refundCents: DEPOSIT_CENTS,
        sentPaymentIds: [],
        idempotencyKey: unique("cancel"),
      },
      staff.actor as StaffActor
    );
    expect(done.stripeCents).toBe(0);
    expect(done.problems).toEqual(["Stripe didn't make the refund: Charge ch_test has already been refunded."]);
    expect((await tripRow(trip.tripId))?.stage).toBe("CANCELLED");
    const [failed] = await refundsOf([cardId]);
    expect(failed.status).toBe("FAILED");
    // A failed refund lowers nothing, and the guest isn't told about it.
    expect(await creditsOf(trip.tripId)).toEqual([]);
    expect(await messagesKeyed(`refund_issued:${failed.id}`)).toEqual([]);
  });

  it("cancels with nothing back", async () => {
    const { staff, trip } = await paidByCardAndZelle();
    const done = await cancelAndRefundFlow(
      {
        tripId: trip.tripId,
        reason: "KOS",
        notifyGuest: false,
        refundCents: 0,
        sentPaymentIds: [],
        idempotencyKey: unique("cancel"),
      },
      staff.actor as StaffActor
    );
    expect(done).toMatchObject({ stripeCents: 0, recordedCents: 0, toSend: [], problems: [] });
    expect((await tripRow(trip.tripId))?.stage).toBe("CANCELLED");
    expect(await money(trip.tripId)).toEqual({ totalCents: TOTAL_CENTS, paidCents: TOTAL_CENTS });
  });

  it("decides the owner's pay with the cancel, so no decision is left waiting", async () => {
    const staff = await makeStaff(["admin", "superadmin"]);
    const guest = await makeGuest();
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    const trip = await makeQuotedTrip(staff.actor, boat.boatId);
    await runUseCase(setOwnerPay, { tripBoatId: trip.tripBoatId, ownerPayCents: 70_000 }, staff.actor as StaffActor);
    const { sessionId } = await openCheckout(trip.tripId, guest.actor, "DEPOSIT");
    payCheckoutSession(sessionId);
    expect(await fulfillCheckoutFlow(sessionId, "return")).toMatchObject({ kind: "recorded" });

    // Half the deposit back; the owner gets their share of the half kept.
    const kept = DEPOSIT_CENTS - Math.round(DEPOSIT_CENTS / 2);
    const share = Math.round((70_000 * kept) / TOTAL_CENTS);
    await cancelAndRefundFlow(
      {
        tripId: trip.tripId,
        reason: "GUEST",
        notifyGuest: false,
        refundCents: Math.round(DEPOSIT_CENTS / 2),
        sentPaymentIds: [],
        ownerPay: [{ tripBoatId: trip.tripBoatId, ownerPayCents: share }],
        idempotencyKey: unique("cancel"),
      },
      staff.actor as StaffActor
    );
    const row = await tripRow(trip.tripId);
    const [tb] = await tripBoatsOf(trip.tripId);
    expect(row?.stage).toBe("CANCELLED");
    expect(tb.ownerPayCents).toBe(share);
    // Set at the cancel's own moment: the decision hold sees it as made.
    expect(tb.ownerPaySetAt?.getTime()).toBe(row?.closedAt?.getTime());
    const facts = await loadOneTripMoneyFacts(db, trip.tripId);
    const hold = payoutHold({
      hasOpenDispute: false,
      stage: "CANCELLED",
      ownerPaySetAt: tb.ownerPaySetAt,
      tripClosedAt: row?.closedAt ?? null,
      boatRemovedAt: null,
      tripPaidCents: facts ? paidCents(facts) : 0,
      lastRefundAt: null,
      boatEndsAt: tb.endsAt,
    });
    expect(hold).not.toBe("CANCELLED_AWAITING_DECISION");
  });
});
