import { afterEach, describe, expect, it, vi } from "vitest";

const update = vi.hoisted(() => vi.fn(async (_id: string, _email: string) => {}));
vi.mock("@/features/payments/stripe/customer", () => ({ updateStripeCustomerEmail: update }));

const { updateStripeCustomerEmailFlow } = await import("./update-stripe-customer-email.flow");

const input = { customerId: "c-1", stripeCustomerId: "cus_A", email: "new@example.com" };

afterEach(() => {
  update.mockReset();
  vi.restoreAllMocks();
});

describe("updateStripeCustomerEmailFlow", () => {
  it("puts the new email on the Stripe customer", async () => {
    await updateStripeCustomerEmailFlow(input);
    expect(update).toHaveBeenCalledWith("cus_A", "new@example.com");
  });

  it("never throws, and logs a failure with the ids but never the address", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    update.mockRejectedValueOnce(
      Object.assign(new Error("Invalid email address: new@example.com"), {
        type: "StripeInvalidRequestError",
        code: "email_invalid",
        statusCode: 400,
      })
    );
    await expect(updateStripeCustomerEmailFlow(input)).resolves.toBeUndefined();
    const line = String(logged.mock.calls[0]?.[0]);
    expect(line).toContain("cus_A");
    expect(line).toContain("c-1");
    expect(line).toContain("email_invalid");
    expect(logged.mock.calls.flat().join(" ")).not.toContain("new@example.com");

    update.mockRejectedValueOnce(new Error("socket hang up from new@example.com"));
    await updateStripeCustomerEmailFlow(input);
    expect(logged.mock.calls.flat().join(" ")).not.toContain("new@example.com");
  });
});
