import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PreparedCheckout } from "../use-cases/prepare-checkout";

/**
 * createCheckoutSession with Stripe stood in: which methods the pay page
 * offers is Stripe's setting, so the session's slow ones (rule 8.3) are
 * handed back for the caller to raise.
 */

const m = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock("@/shared/lib/services/stripe.service", () => ({
  getStripe: () => ({ checkout: { sessions: { create: m.create } } }),
}));
vi.mock("@/shared/lib/utils/base-url", () => ({ getBaseUrl: () => "https://kos.test" }));

const { createCheckoutSession, SLOW_PAYMENT_METHODS } = await import("./checkout");

const EXPIRES = Math.ceil(Date.now() / 1000) + 3_600;

const prepared: PreparedCheckout = {
  paymentId: "pay1",
  tripId: "trip1",
  tripRef: "KOS-1042",
  option: "FULL",
  amountCents: 103_990,
  label: "KOS-1042",
  description: "KOS-1042",
  stripeCustomerId: "cus_1",
  expiresAt: new Date(EXPIRES * 1000),
  reuseUrl: null,
  expireSessionIds: [],
};

/** The session as Stripe answers, with the methods its configuration put on the page. */
const answer = (payment_method_types?: string[]) => ({
  id: "cs_1",
  url: "https://checkout.stripe.test/c/1",
  expires_at: EXPIRES,
  payment_method_types,
});

beforeEach(() => vi.clearAllMocks());

describe("createCheckoutSession's slow methods", () => {
  it("is empty for card and wallets", async () => {
    m.create.mockResolvedValue(answer(["card", "link"]));
    expect(await createCheckoutSession(prepared)).toEqual({
      id: "cs_1",
      url: "https://checkout.stripe.test/c/1",
      expiresAt: new Date(EXPIRES * 1000),
      slowMethods: [],
    });
  });

  it("names a bank debit the configuration put back on the page", async () => {
    m.create.mockResolvedValue(answer(["card", "us_bank_account", "link", "sepa_debit"]));
    const { slowMethods } = await createCheckoutSession(prepared);
    expect(slowMethods).toEqual(["ACH Direct Debit", "SEPA Direct Debit"]);
  });

  it("knows every method on the list", async () => {
    m.create.mockResolvedValue(
      answer(["card", ...Object.keys(SLOW_PAYMENT_METHODS), "affirm", "constructor"])
    );
    const { slowMethods } = await createCheckoutSession(prepared);
    expect(slowMethods).toEqual([
      "ACH Direct Debit",
      "SEPA Direct Debit",
      "Canadian pre-authorized debit",
      "BECS Direct Debit",
      "Bacs Direct Debit",
      "Sofort",
      "Bank transfer",
    ]);
  });

  it("takes a session with no list as offering none", async () => {
    m.create.mockResolvedValue(answer());
    expect((await createCheckoutSession(prepared)).slowMethods).toEqual([]);
  });
});
