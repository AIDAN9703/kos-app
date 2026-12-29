import { eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { payments, stripeEvents, trips } from "@/database/schema";
import { fulfillCheckoutFlow } from "@/features/payments/use-cases/fulfill-checkout.flow";
import { handleStripeEventFlow } from "@/features/payments/use-cases/handle-stripe-event.flow";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { loadOneTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { addDays, localDate } from "@/shared/domain/local-time";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { tripMoney } from "@/shared/money";
import {
  busyRowsOf,
  DEPOSIT_CENTS,
  eventsOf,
  makeBoat,
  makeGuest,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  openCheckout,
  outside,
  payCheckoutSession,
  paymentsOf,
  stripeEvent,
  TOTAL_CENTS,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

/** The fixture boats are in Miami. */
const ZONE = "America/New_York";

/** How many times Stripe was asked for this intent's refunds (syncRefundsFlow, queued once per recording). */
const refundSyncs = (paymentIntentId: string) =>
  outside.stripeCalls.filter((c) => c === `refunds.list ${paymentIntentId}`).length;

/**
 * ARCHITECTURE 4.2: the webhook, the trip page's return and the sweeper all
 * fulfill the same session, at the same time or one after another. The
 * payment is recorded once, under the trip's lock, and only that call sends
 * the receipt (one message row, one email). A bank debit is recorded once
 * while it clears and once when it clears.
 */
describe("fulfilling one paid checkout twice", () => {
  it("records the payment once and sends one receipt", async () => {
    const staff = await makeStaff();
    const guest = await makeGuest();
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boat.boatId);
    const { sessionId, paymentId } = await openCheckout(trip.tripId, guest.actor, "DEPOSIT");
    const { paymentIntentId, chargeId } = payCheckoutSession(sessionId, { feeCents: 1_850 });

    // The webhook and the guest's return land together.
    const outcomes = await Promise.all([
      fulfillCheckoutFlow(sessionId, "webhook"),
      fulfillCheckoutFlow(sessionId, "return"),
    ]);
    expect(outcomes.map((o) => o.kind).sort()).toEqual(["already", "recorded"]);
    const recorded = outcomes.find((o) => o.kind === "recorded");
    expect(recorded).toMatchObject({ tripId: trip.tripId, paymentId, reserve: "reserved" });

    // Then Stripe delivers the event (twice, as it may), and the sweeper looks too.
    const event = stripeEvent("checkout.session.completed", {
      id: sessionId,
      object: "checkout.session",
    });
    await handleStripeEventFlow(event);
    await handleStripeEventFlow(event);
    expect(await fulfillCheckoutFlow(sessionId, "sweeper")).toEqual({
      kind: "already",
      tripId: trip.tripId,
      paymentId,
    });

    // One payment, with Stripe's facts.
    const rows = await paymentsOf(trip.tripId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: paymentId,
      state: "SUCCEEDED",
      method: "CARD",
      checkoutOption: "DEPOSIT",
      stripePaymentIntentId: paymentIntentId,
      stripeChargeId: chargeId,
      stripeMethodType: "card",
      stripeFeeCents: 1_850,
    });
    expect(rows[0].receivedAt).toBeInstanceOf(Date);

    // Recorded and announced once; the deposit reserved the trip.
    expect(await eventsOf(trip.tripId, EVENT_TYPES.PAYMENT_RECEIVED)).toHaveLength(1);
    const reservedMoves = (await eventsOf(trip.tripId, EVENT_TYPES.STAGE_CHANGED)).filter(
      (e) => (e.after as { stage?: string } | null)?.stage === "RESERVED"
    );
    expect(reservedMoves).toHaveLength(1);
    expect((await tripRow(trip.tripId))?.stage).toBe("RESERVED");
    const busy = await busyRowsOf(boat.boatId);
    expect(busy.map((b) => ({ kind: b.kind, tripBoatId: b.tripBoatId }))).toEqual([
      { kind: "TRIP", tripBoatId: trip.tripBoatId },
    ]);

    // One receipt: one message row, delivered once (to the test inbox, off production).
    const receipts = await messagesKeyed(`receipt:${paymentId}`);
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({
      template: "guest.payment_receipt",
      toAddress: trip.customerEmail,
      status: "SENT",
      tripId: trip.tripId,
    });
    expect(outside.emails.filter((e) => e.idempotencyKey === receipts[0].id)).toHaveLength(1);
    // Rule 8.6: paid today, paid in total, what's left (the stored payload a retry re-renders).
    expect((receipts[0].data as { payload: { receipt: unknown } }).payload.receipt).toMatchObject({
      paidTodayCents: DEPOSIT_CENTS,
      paidTotalCents: DEPOSIT_CENTS,
      leftCents: TOTAL_CENTS - DEPOSIT_CENTS,
      status: "DEPOSIT_PAID",
    });

    // One team alert per recipient (the trip's staff owner).
    const alerts = await messagesKeyed(`team:payment_received:${paymentId}:`);
    expect(alerts.map((m) => m.toAddress)).toEqual([staff.email]);

    // The webhook event was claimed once and is marked processed.
    const [logged] = await db.select().from(stripeEvents).where(eq(stripeEvents.id, event.id));
    expect(logged).toMatchObject({ type: "checkout.session.completed", attempts: 1 });
    expect(logged.processedAt).toBeInstanceOf(Date);

    // Only the recording call queued the after-commit work. The refund catch-up
    // isn't deduped by a message key, so it shows a second queueing that the rows can't.
    expect(refundSyncs(paymentIntentId)).toBe(1);
  });

  it("records a bank debit once while it clears and once when it clears", async () => {
    const staff = await makeStaff();
    const guest = await makeGuest();
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boat.boatId);
    const { sessionId, paymentId } = await openCheckout(trip.tripId, guest.actor, "DEPOSIT");

    // Submitted: checkout.session.completed with the debit still processing.
    const { paymentIntentId } = payCheckoutSession(sessionId, { bankDebit: "clearing" });
    const clearing = await Promise.all([
      fulfillCheckoutFlow(sessionId, "webhook"),
      fulfillCheckoutFlow(sessionId, "return"),
    ]);
    expect(clearing.map((o) => o.kind).sort()).toEqual(["already", "recorded"]);
    expect(clearing.find((o) => o.kind === "recorded")).toMatchObject({ reserve: "clearing" });
    expect((await paymentsOf(trip.tripId))[0]).toMatchObject({
      state: "PROCESSING",
      method: "BANK_DEBIT",
      receivedAt: null,
    });
    expect((await tripRow(trip.tripId))?.stage).toBe("QUOTED");
    expect((await busyRowsOf(boat.boatId)).map((b) => b.kind)).toEqual(["PAYMENT_CLEARING"]);
    expect(await eventsOf(trip.tripId, EVENT_TYPES.PAYMENT_CLEARING)).toHaveLength(1);
    expect(await messagesKeyed(`payment_clearing:${paymentId}`)).toHaveLength(1);
    expect(await messagesKeyed(`receipt:${paymentId}`)).toEqual([]);

    // Cleared: async_payment_succeeded, delivered while the guest reloads the page.
    payCheckoutSession(sessionId, { bankDebit: "cleared", feeCents: 500 });
    const cleared = await Promise.all([
      fulfillCheckoutFlow(sessionId, "webhook"),
      fulfillCheckoutFlow(sessionId, "return"),
    ]);
    expect(cleared.map((o) => o.kind).sort()).toEqual(["already", "recorded"]);
    expect(cleared.find((o) => o.kind === "recorded")).toMatchObject({ reserve: "reserved" });
    await handleStripeEventFlow(
      stripeEvent("checkout.session.async_payment_succeeded", {
        id: sessionId,
        object: "checkout.session",
      })
    );

    const rows = await paymentsOf(trip.tripId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      state: "SUCCEEDED",
      method: "BANK_DEBIT",
      stripeMethodType: "us_bank_account",
      stripeFeeCents: 500,
    });
    expect((await tripRow(trip.tripId))?.stage).toBe("RESERVED");
    expect((await busyRowsOf(boat.boatId)).map((b) => b.kind)).toEqual(["TRIP"]);
    expect(await eventsOf(trip.tripId, EVENT_TYPES.PAYMENT_RECEIVED)).toHaveLength(1);
    expect(await messagesKeyed(`payment_clearing:${paymentId}`)).toHaveLength(1);
    const receipts = await messagesKeyed(`receipt:${paymentId}`);
    expect(receipts).toHaveLength(1);
    expect(outside.emails.filter((e) => e.idempotencyKey === receipts[0].id)).toHaveLength(1);
    expect((receipts[0].data as { payload: { receipt: unknown } }).payload.receipt).toMatchObject({
      paidTodayCents: DEPOSIT_CENTS,
      paidTotalCents: DEPOSIT_CENTS,
    });
    // The clearing record queues no refund catch-up; the cleared one queues it once.
    expect(refundSyncs(paymentIntentId)).toBe(1);
  });

  /**
   * Lead decision 1 (ARCHITECTURE 4.2, rule 8.1): settling a checkout judges
   * "needed to reserve" on the region-local date it was opened (the payment
   * row's created_at), not the day it settles. A deposit checkout opened
   * before the due date, whose bank debit clears after it, still reserves.
   * A staff-recorded payment is judged today, so the same deposit doesn't.
   */
  it("judges a settling deposit on the day its checkout opened", async () => {
    const staff = await makeStaff();
    const guest = await makeGuest();
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId, {
      window: tripWindow(30),
    });
    const twin = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId, {
      window: tripWindow(30),
    });
    const { sessionId, paymentId } = await openCheckout(trip.tripId, guest.actor, "DEPOSIT");
    payCheckoutSession(sessionId, { bankDebit: "clearing" });
    expect(await fulfillCheckoutFlow(sessionId, "webhook")).toMatchObject({
      kind: "recorded",
      reserve: "clearing",
    });

    // The checkout was opened ten days ago; staff have since moved the due date to yesterday.
    const today = localDate(new Date(), ZONE);
    const yesterday = addDays(today, -1);
    await inTransaction(async (tx) => {
      await tx
        .update(payments)
        .set({ createdAt: sql`now() - interval '10 days'` })
        .where(eq(payments.id, paymentId));
      await tx
        .update(trips)
        .set({ balanceDueOn: yesterday })
        .where(inArray(trips.id, [trip.tripId, twin.tripId]));
    });
    const [opened] = await paymentsOf(trip.tripId);
    expect(localDate(opened.createdAt, ZONE) < yesterday).toBe(true);
    for (const id of [trip.tripId, twin.tripId]) {
      const facts = await loadOneTripMoneyFacts(db, id);
      expect(tripMoney(facts!, today)).toMatchObject({
        dueDate: yesterday,
        requiredToReserveCents: TOTAL_CENTS,
      });
    }

    // The debit clears today: judged on the day it opened, the deposit was enough.
    payCheckoutSession(sessionId, { bankDebit: "cleared" });
    expect(await fulfillCheckoutFlow(sessionId, "webhook")).toMatchObject({
      kind: "recorded",
      reserve: "reserved",
    });
    expect((await tripRow(trip.tripId))?.stage).toBe("RESERVED");
    const [reserved] = (await eventsOf(trip.tripId, EVENT_TYPES.STAGE_CHANGED)).filter(
      (e) => (e.after as { stage?: string } | null)?.stage === "RESERVED"
    );
    expect(reserved.data).toMatchObject({ paidCents: DEPOSIT_CENTS, requiredCents: DEPOSIT_CENTS });

    // The control: the same deposit recorded by staff today, on the twin, is judged today.
    const manual = await runUseCase(
      recordManualPayment,
      {
        tripId: twin.tripId,
        amountCents: DEPOSIT_CENTS,
        method: "ZELLE",
        receivedAt: new Date(),
        idempotencyKey: unique("zelle"),
      },
      staff.actor
    );
    expect(manual.reserve).toBe("not_enough");
    expect((await tripRow(twin.tripId))?.stage).toBe("QUOTED");
  });
});

/**
 * KOS-1054: while a bank debit clears the guest has paid, and the same money
 * taken again by Zelle is a refund later. Recording it is asked once, never
 * refused: it may be other money. When the debit then lands on a trip that is
 * already paid, it's recorded too, and the team's payment alert says to refund
 * the extra.
 */
describe("money recorded by hand while a bank debit clears", () => {
  it("asks first, records nothing until told to, then records it; the debit landing after tells the team to refund the extra", async () => {
    const staff = await makeStaff();
    const guest = await makeGuest();
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boat.boatId);
    const { sessionId, paymentId } = await openCheckout(trip.tripId, guest.actor, "FULL");
    payCheckoutSession(sessionId, { bankDebit: "clearing" });
    await fulfillCheckoutFlow(sessionId, "webhook");

    const key = unique("zelle");
    const zelle = (acknowledgeWarnings: boolean) =>
      runUseCase(
        recordManualPayment,
        {
          tripId: trip.tripId,
          amountCents: TOTAL_CENTS,
          method: "ZELLE",
          receivedAt: new Date(),
          idempotencyKey: key,
          acknowledgeWarnings,
        },
        staff.actor
      );

    await expect(zelle(false)).rejects.toMatchObject({
      violations: [
        {
          code: "PAYMENT_CLEARING",
          hard: false,
          message: expect.stringContaining("is still clearing on this trip"),
        },
      ],
    });
    expect((await paymentsOf(trip.tripId)).map((p) => p.state)).toEqual(["PROCESSING"]);
    expect(await eventsOf(trip.tripId, EVENT_TYPES.PAYMENT_RECORDED)).toEqual([]);

    const recorded = await zelle(true);
    expect(recorded.reserve).toBe("reserved");
    expect((await paymentsOf(trip.tripId)).map((p) => [p.method, p.state])).toEqual([
      ["BANK_DEBIT", "PROCESSING"],
      ["ZELLE", "SUCCEEDED"],
    ]);
    // Nothing says "received" for the debit yet: it's still clearing.
    expect(await messagesKeyed(`team:payment_received:${paymentId}:`)).toEqual([]);

    // Days later the debit clears. Real money is never refused: it's recorded on the trip the
    // Zelle already reserved, which is now paid twice.
    payCheckoutSession(sessionId, { bankDebit: "cleared" });
    expect(await fulfillCheckoutFlow(sessionId, "webhook")).toMatchObject({
      kind: "recorded",
      paymentId,
      reserve: "unchanged",
    });
    expect((await paymentsOf(trip.tripId)).map((p) => [p.method, p.state, p.amountCents])).toEqual([
      ["BANK_DEBIT", "SUCCEEDED", TOTAL_CENTS],
      ["ZELLE", "SUCCEEDED", TOTAL_CENTS],
    ]);
    const facts = await loadOneTripMoneyFacts(db, trip.tripId);
    expect(tripMoney(facts!, localDate(new Date(), ZONE))).toMatchObject({
      paidCents: 2 * TOTAL_CENTS,
      refundDueCents: TOTAL_CENTS,
    });

    // The team's alert for that landing says so, in the row a retry re-renders and in the email.
    const OVERPAID =
      "This trip is now paid more than its total. Refund the extra from the trip page.";
    const alerts = await messagesKeyed(`team:payment_received:${paymentId}:`);
    expect(alerts.map((m) => m.toAddress)).toEqual([staff.email]);
    expect(alerts[0]).toMatchObject({ template: "team.alert", tripId: trip.tripId });
    expect((alerts[0].data as { payload: { note?: string } }).payload.note).toContain(OVERPAID);
    const [email] = outside.emails.filter((e) => e.idempotencyKey === alerts[0].id);
    expect(email?.text).toContain(OVERPAID);
  });
});
