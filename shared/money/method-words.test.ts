import { describe, expect, it } from "vitest";
import { paymentMethodWords, payoutMethodWords } from "./method-words";

describe("method words", () => {
  it("names how a guest paid inside a sentence", () => {
    expect(paymentMethodWords("CARD")).toBe("card");
    expect(paymentMethodWords("BANK_DEBIT")).toBe("bank debit");
    expect(paymentMethodWords("MARKETPLACE")).toBe("marketplace payout");
    expect(paymentMethodWords("ZELLE")).toBe("Zelle");
  });

  it("names each payout method", () => {
    expect(payoutMethodWords("STRIPE")).toBe("direct deposit");
    expect(payoutMethodWords("ZELLE")).toBe("Zelle");
    expect(payoutMethodWords("OUTSIDE_APP")).toBe("paid outside the app");
  });
});
