import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  runUseCase: vi.fn(),
  getPayment: vi.fn(),
  getRefund: vi.fn(),
  createStripeRefund: vi.fn(),
  sendRefundIssuedFlow: vi.fn(),
}));
vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("@/features/payments/queries/payments.reads", () => ({
  getPayment: m.getPayment,
  getRefund: m.getRefund,
}));
vi.mock("@/features/payments/stripe/refunds", () => ({
  createStripeRefund: m.createStripeRefund,
}));
vi.mock("./payment-messages.flow", () => ({ sendRefundIssuedFlow: m.sendRefundIssuedFlow }));
// The use cases are only passed to runUseCase here; refunds.test.ts covers them.
vi.mock("./prepare-refund", () => ({ prepareRefund: "prepareRefund" }));
vi.mock("./record-refund-result", () => ({ recordRefundResult: "recordRefundResult" }));

const { refundPaymentFlow } = await import("./refund-payment.flow");
const { ConflictError } = await import("@/shared/lib/errors");

const staff = { kind: "STAFF", userId: "staff1", roles: ["admin"] } as const;
const input = {
  paymentId: "pay1",
  amountCents: 30_000,
  reason: "GOODWILL" as const,
  creditCents: 0,
  notifyGuest: true,
  idempotencyKey: "k1",
};

beforeEach(() => {
  vi.clearAllMocks();
  m.runUseCase.mockImplementation(async (uc: string) =>
    uc === "prepareRefund" ? { refundId: "ref1", stripe: { paymentIntentId: "pi_1" } } : undefined
  );
  m.getRefund.mockResolvedValue({ id: "ref1", paymentId: "pay1", amountCents: 30_000 });
  m.getPayment.mockResolvedValue({ id: "pay1", tripId: "trip1" });
});

describe("refundPaymentFlow", () => {
  it("records Stripe's answer and emails the guest once it's made", async () => {
    m.createStripeRefund.mockResolvedValue({ id: "re_1", status: "SUCCEEDED" });
    expect(await refundPaymentFlow(input, staff)).toEqual({ refundId: "ref1" });
    expect(m.createStripeRefund).toHaveBeenCalledWith({
      refundId: "ref1",
      tripId: "trip1",
      paymentIntentId: "pi_1",
      amountCents: 30_000,
    });
    expect(m.runUseCase).toHaveBeenCalledWith(
      "recordRefundResult",
      { refundId: "ref1", result: { id: "re_1", status: "SUCCEEDED" } },
      staff
    );
    expect(m.sendRefundIssuedFlow).toHaveBeenCalledWith({ refundId: "ref1" });
  });

  it.each(["FAILED", "CANCELLED"] as const)(
    "tells staff, and not the guest, when Stripe answers with a refund already %s",
    async (status) => {
      m.createStripeRefund.mockResolvedValue({ id: "re_1", status });
      await expect(refundPaymentFlow(input, staff)).rejects.toBeInstanceOf(ConflictError);
      expect(m.runUseCase).toHaveBeenCalledWith(
        "recordRefundResult",
        { refundId: "ref1", result: { id: "re_1", status } },
        staff
      );
      expect(m.sendRefundIssuedFlow).not.toHaveBeenCalled();
    }
  );

  it("tells staff when Stripe refuses", async () => {
    m.createStripeRefund.mockResolvedValue({ failure: "charge_already_refunded" });
    await expect(refundPaymentFlow(input, staff)).rejects.toThrow("charge_already_refunded");
    expect(m.sendRefundIssuedFlow).not.toHaveBeenCalled();
  });
});
