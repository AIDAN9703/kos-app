import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Where a password sign-in, a password sign-up and its code step finish:
 * /after-sign-in, carrying the page asked for, so the person lands there or
 * in their own area. Never "/" by default.
 */

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: <T>(initial: T) => [initial, () => undefined],
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/shared/lib/auth/auth-client", () => ({
  useSession: () => ({ refetch: async () => null }),
}));
vi.mock("@/shared/lib/hooks/use-toast", () => ({ toast: () => undefined }));

const { useAuth } = await import("./useAuth");

const BOOKING = "/bookings/b1/details?start=2026-12-01T10%3A00&guests=6";
const BACK_TO_BOOKING = `/after-sign-in?callbackUrl=${encodeURIComponent(BOOKING)}`;

beforeEach(() => {
  router.push.mockClear();
});

describe("useAuth", () => {
  it("finish goes through /after-sign-in, with the page asked for or none", async () => {
    const { finish } = useAuth();
    await finish(undefined);
    await finish("/");
    await finish(BOOKING);
    expect(router.push.mock.calls).toEqual([
      ["/after-sign-in"],
      ["/after-sign-in"],
      [BACK_TO_BOOKING],
    ]);
  });

  it("a sign-in that works moves on the same way", async () => {
    const { handleAuth } = useAuth<{ email: string }>();
    const signedIn = async () => ({ success: true });
    await handleAuth({ email: "a@b.co" }, signedIn);
    await handleAuth({ email: "a@b.co" }, signedIn, BOOKING);
    expect(router.push.mock.calls).toEqual([["/after-sign-in"], [BACK_TO_BOOKING]]);
  });

  it("stays put when the form has a next step (the sign-up's code)", async () => {
    const { handleAuth } = useAuth<{ email: string }>();
    await handleAuth({ email: "a@b.co" }, async () => ({ success: true }), BOOKING, undefined, {
      stay: true,
    });
    expect(router.push).not.toHaveBeenCalled();
  });
});
