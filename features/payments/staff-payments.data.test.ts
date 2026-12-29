import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InvalidFields } from "@/shared/lib/errors";

/**
 * Record a payment's door (recordManualPayment), with the trip's access and
 * the use case stood in: the day it arrived can't be one still to come on the
 * team's calendar, which is the one Financials counts it on. The "continue
 * anyway" to the use case's warnings reaches it only when it was given.
 */

const mocks = vi.hoisted(() => ({ runUseCase: vi.fn() }));

vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/features/payments/queries/payments.reads", () => ({}));
vi.mock("@/features/trips/trip-access", () => ({
  assertTripAccess: async () => ({ user: { id: "me", roles: ["superadmin"], isStaff: true } }),
}));
vi.mock("@/shared/lib/utils/auth-utils", () => ({ can: () => true }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: mocks.runUseCase }));
vi.mock("./use-cases", () => ({ recordManualPayment: { name: "recordManualPayment" } }));

const { recordManualPayment } = await import("./staff-payments.data");

const record = (receivedAt: unknown, more: { acknowledgeWarnings?: boolean } = {}) =>
  recordManualPayment({
    tripId: "6f1c2a52-6b0e-4a43-9d38-5a2f6f0f6b11",
    amountCents: 10_000,
    method: "ZELLE",
    receivedAt,
    idempotencyKey: "one-time-key",
    ...more,
  });

beforeEach(() => {
  vi.clearAllMocks();
  // 8 AM on Nov 30 in Miami: 3 PM in Athens.
  vi.useFakeTimers({ now: new Date("2026-11-30T13:00:00Z") });
});
afterEach(() => vi.useRealTimers());

describe("recording a payment", () => {
  it("takes today, later hours of it included, and days before", async () => {
    // The dialog sends noon on the team's clock, still ahead at 8 AM.
    for (const at of ["2026-11-30T17:00:00Z", "2026-12-01T04:59:59Z", "2026-11-02T17:00:00Z"]) {
      await record(new Date(at));
    }
    expect(mocks.runUseCase).toHaveBeenCalledTimes(3);
  });

  it("refuses a day still to come for the team, though it's begun where the trip is", async () => {
    vi.setSystemTime(new Date("2026-12-01T01:00:00Z")); // 8 PM in Miami, Dec 1 in Athens
    const refused = record(new Date("2026-12-01T17:00:00Z"));
    await expect(refused).rejects.toBeInstanceOf(InvalidFields);
    await expect(refused).rejects.toMatchObject({
      fieldErrors: { receivedAt: ["That day hasn't happened yet"] },
    });
    expect(mocks.runUseCase).not.toHaveBeenCalled();
  });

  it("still asks for a day it can read", async () => {
    await expect(record("soon")).rejects.toMatchObject({
      fieldErrors: { receivedAt: ["Pick the day it arrived."] },
    });
  });

  it("hands the use case the answer to its warnings, and none when none was given", async () => {
    const at = new Date("2026-11-30T17:00:00Z");
    await record(at);
    await record(at, { acknowledgeWarnings: true });
    const [first, second] = mocks.runUseCase.mock.calls.map(([, input]) => input);
    // Left out, the use case asks: a form that never sent it can't have said yes.
    expect(first).not.toHaveProperty("acknowledgeWarnings");
    expect(second).toMatchObject({ acknowledgeWarnings: true, idempotencyKey: "one-time-key" });
  });
});
