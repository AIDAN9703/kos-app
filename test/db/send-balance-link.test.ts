import { describe, expect, it } from "vitest";
import { fulfillCheckoutFlow } from "@/features/payments/use-cases/fulfill-checkout.flow";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { reserveWithoutPayment } from "@/features/trips/use-cases/reserve-without-payment";
import { sendBalanceLink } from "@/features/trips/use-cases/send-balance-link";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { RuleError, StageError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import {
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
  TOTAL_CENTS,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

async function payByZelle(staff: StaffActor, tripId: string, amountCents: number) {
  return runUseCase(
    recordManualPayment,
    {
      tripId,
      amountCents,
      method: "ZELLE",
      receivedAt: new Date(),
      idempotencyKey: unique("zelle"),
    },
    staff
  );
}

/**
 * PORTALS 6.1 g, 9.3: Send the balance link. A booked trip's guest is sent
 * their trip link to pay what's left, now: the balance reminder before the
 * due date, "due today" from it. Each press is its own message, logged on
 * the timeline; nothing goes out when nothing is owed.
 */
describe("Send the balance link", () => {
  it("emails the reminder with the link, and logs it, each time it's pressed", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(30) });
    expect((await payByZelle(staff.actor, trip.tripId, DEPOSIT_CENTS)).reserve).toBe("reserved");

    const first = await runUseCase(
      sendBalanceLink,
      { tripId: trip.tripId, email: true, sms: false },
      staff.actor
    );
    expect(first).toEqual({ balanceCents: TOTAL_CENTS - DEPOSIT_CENTS });
    await runUseCase(
      sendBalanceLink,
      { tripId: trip.tripId, email: true, sms: false },
      staff.actor
    );

    const sent = await messagesKeyed(`balance_link:${trip.tripId}:`);
    expect(sent.map((m) => [m.channel, m.template, m.status, m.toAddress])).toEqual([
      ["EMAIL", "guest.balance_reminder", "SENT", trip.customerEmail],
      ["EMAIL", "guest.balance_reminder", "SENT", trip.customerEmail],
    ]);
    // Off production a guest's email goes to the test inbox; the row keeps who it was for.
    expect(outside.emails.filter((e) => e.subject.startsWith("Your balance is due"))).toHaveLength(
      2
    );
    const logged = await eventsOf(trip.tripId, EVENT_TYPES.BALANCE_LINK_SENT);
    expect(logged).toHaveLength(2);
    expect(logged[0].summary).toMatch(/^Pay link sent to Test by email: \$/);
  });

  it("says it's due today once the due date has come", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    // Inside the 7-day window: the balance is due now.
    const trip = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(3) });
    await payByZelle(staff.actor, trip.tripId, 20_000);
    // Pay later reserves it with most of the price still owed.
    await runUseCase(
      reserveWithoutPayment,
      { tripId: trip.tripId, reason: "Pays at the dock" },
      staff.actor
    );
    expect((await tripRow(trip.tripId))?.stage).toBe("RESERVED");

    await runUseCase(
      sendBalanceLink,
      { tripId: trip.tripId, email: true, sms: false },
      staff.actor
    );
    const [sent] = await messagesKeyed(`balance_link:${trip.tripId}:`);
    expect(sent.template).toBe("guest.balance_due");
  });

  it("is refused while the guest's bank payment of the balance is clearing: nothing is sent or logged", async () => {
    const staff = await makeStaff();
    const guest = await makeGuest();
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(30) });
    expect((await payByZelle(staff.actor, trip.tripId, DEPOSIT_CENTS)).reserve).toBe("reserved");
    // The guest pays the balance by bank debit: submitted, not landed yet (KOS-1054).
    const { sessionId } = await openCheckout(trip.tripId, guest.actor, "BALANCE");
    payCheckoutSession(sessionId, { bankDebit: "clearing" });
    await fulfillCheckoutFlow(sessionId, "webhook");

    await expect(
      runUseCase(sendBalanceLink, { tripId: trip.tripId, email: true, sms: false }, staff.actor)
    ).rejects.toMatchObject({
      violations: [
        {
          code: "PAYMENT_CLEARING",
          message: "A bank payment that covers the balance is still clearing.",
          hard: true,
        },
      ],
    });
    expect(await messagesKeyed(`balance_link:${trip.tripId}:`)).toEqual([]);
    expect(await eventsOf(trip.tripId, EVENT_TYPES.BALANCE_LINK_SENT)).toEqual([]);
  });

  it("refuses a trip with nothing to pay, a quote, and no channel", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    const quoted = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(40) });
    await expect(
      runUseCase(sendBalanceLink, { tripId: quoted.tripId, email: true, sms: false }, staff.actor)
    ).rejects.toBeInstanceOf(StageError);

    await payByZelle(staff.actor, quoted.tripId, TOTAL_CENTS);
    expect((await tripRow(quoted.tripId))?.stage).toBe("RESERVED");
    await expect(
      runUseCase(sendBalanceLink, { tripId: quoted.tripId, email: true, sms: false }, staff.actor)
    ).rejects.toBeInstanceOf(RuleError);
    await expect(
      runUseCase(sendBalanceLink, { tripId: quoted.tripId, email: false, sms: false }, staff.actor)
    ).rejects.toBeInstanceOf(RuleError);
    expect(await messagesKeyed(`balance_link:${quoted.tripId}:`)).toEqual([]);
    expect(await eventsOf(quoted.tripId, EVENT_TYPES.BALANCE_LINK_SENT)).toEqual([]);
  });
});
