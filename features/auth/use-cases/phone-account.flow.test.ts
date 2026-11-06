import { APIError } from "better-auth/api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEACTIVATED_MESSAGE } from "@/features/auth/deactivated";
import { UserFacingError } from "@/shared/lib/errors";

/**
 * A texted code's sign-in: a deactivated account is told so in the one
 * message every way in uses; any other failure still points to email.
 */

const signInPhoneBooking = vi.hoisted(() => vi.fn());
vi.mock("@/shared/lib/auth/auth", () => ({ auth: { api: { signInPhoneBooking } } }));
vi.mock("@/shared/lib/auth/phone-booking-proof", () => ({
  createPhoneBookingProof: () => "proof",
}));
vi.mock("@/features/users/user.service", () => ({ userService: {} }));
vi.mock("@/features/customers/use-cases", () => ({ linkCustomerToUser: {} }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: async () => undefined }));

const { signInVerifiedAccount } = await import("./phone-account.flow");

const signIn = () => signInVerifiedAccount("user-1", "+13055550100", new Headers());

describe("signInVerifiedAccount", () => {
  beforeEach(() => {
    signInPhoneBooking.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("tells a deactivated account so, by Better Auth's code", async () => {
    signInPhoneBooking.mockRejectedValue(
      APIError.from("FORBIDDEN", { code: "BANNED_USER", message: "Banned" })
    );
    const refused = signIn();
    await expect(refused).rejects.toBeInstanceOf(UserFacingError);
    await expect(refused).rejects.toMatchObject({ message: DEACTIVATED_MESSAGE, status: 403 });
  });

  it("any other failure still says to try email", async () => {
    signInPhoneBooking.mockRejectedValue(
      APIError.from("UNAUTHORIZED", { code: "INVALID_PROOF", message: "Invalid proof" })
    );
    await expect(signIn()).rejects.toMatchObject({
      message: "Could not sign you in. Try email instead.",
    });
    signInPhoneBooking.mockRejectedValue(new Error("connection reset"));
    await expect(signIn()).rejects.toMatchObject({
      message: "Could not sign you in. Try email instead.",
    });
  });

  it("signs the account in when nothing goes wrong", async () => {
    signInPhoneBooking.mockResolvedValue({});
    await expect(signIn()).resolves.toBeUndefined();
    expect(signInPhoneBooking).toHaveBeenCalledWith({
      body: { proof: "proof" },
      headers: expect.any(Headers),
    });
  });
});
