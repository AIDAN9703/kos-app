import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TripRow } from "@/features/trips/trip.types";
import type { Ctx } from "@/shared/lib/use-case";

/**
 * Send the balance link while a bank payment is clearing (KOS-1054): the
 * guest can pay nothing online until it lands, so there is no pay link to
 * send, whether the payment covers the balance or only part of it. The trip's
 * money and the helpers are stood in; the rule and its words are the real ones.
 */

const m = vi.hoisted(() => ({
  getCustomer: vi.fn(),
  lockTrip: vi.fn(),
  assertVisible: vi.fn(),
  emailData: vi.fn(),
  moneyNow: vi.fn(),
  queueGuestMessage: vi.fn(),
  requireStaff: vi.fn(),
  tripEvent: vi.fn(),
}));
vi.mock("@/features/customers/queries/customers.reads", () => ({ getCustomer: m.getCustomer }));
vi.mock("../queries/trips.writes", () => ({ lockTrip: m.lockTrip }));
vi.mock("./trip-helpers", () => ({
  assertVisible: m.assertVisible,
  emailData: m.emailData,
  moneyNow: m.moneyNow,
  queueGuestMessage: m.queueGuestMessage,
  requireStaff: m.requireStaff,
  tripEvent: m.tripEvent,
}));

const { sendBalanceLink } = await import("./send-balance-link");

const ctx = { tx: {} } as unknown as Ctx;
const send = () => sendBalanceLink(ctx, { tripId: "trip1", email: true, sms: false });

/** A Reserved $2,080.00 trip with $1,040.00 left to pay, due in eight days. */
function tripHas(clearingCents: number) {
  m.moneyNow.mockResolvedValue({
    money: { balanceCents: 104_000, clearingCents, dueDate: "2026-10-30" },
    today: "2026-10-22",
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.lockTrip.mockResolvedValue({ id: "trip1", stage: "RESERVED", customerId: "c1" } as TripRow);
  m.emailData.mockResolvedValue({
    customerName: "Maria Lopez",
    customerEmail: "maria@example.com",
    customerPhone: null,
  });
  m.getCustomer.mockResolvedValue({ smsConsentAt: null, smsOptedOutAt: null });
  m.tripEvent.mockResolvedValue("event1");
});

describe("Send the balance link while a bank payment is clearing", () => {
  it("sends the reminder with nothing clearing", async () => {
    tripHas(0);
    await expect(send()).resolves.toEqual({ balanceCents: 104_000 });
    expect(m.queueGuestMessage).toHaveBeenCalledTimes(1);
    expect(m.queueGuestMessage.mock.calls[0][1]).toMatchObject({
      template: "guest.balance_reminder",
      dedupeKey: "balance_link:trip1:event1",
    });
  });

  it("is refused when the bank payment covers the balance: the guest has paid", async () => {
    tripHas(104_000);
    await expect(send()).rejects.toMatchObject({
      violations: [
        {
          code: "PAYMENT_CLEARING",
          message: "A bank payment that covers the balance is still clearing.",
          hard: true,
        },
      ],
    });
    expect(m.tripEvent).not.toHaveBeenCalled();
    expect(m.queueGuestMessage).not.toHaveBeenCalled();
  });

  it("is refused when it covers only part: nothing can be paid online until it lands", async () => {
    tripHas(50_000);
    await expect(send()).rejects.toMatchObject({
      violations: [
        {
          code: "PAYMENT_CLEARING",
          message:
            "A bank payment is still clearing on this trip. The guest can pay the rest online once it lands.",
          hard: true,
        },
      ],
    });
    expect(m.tripEvent).not.toHaveBeenCalled();
    expect(m.queueGuestMessage).not.toHaveBeenCalled();
  });
});
