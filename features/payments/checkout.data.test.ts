import { beforeEach, describe, expect, it, vi } from "vitest";
import { SEE_THE_PRICE } from "@/features/trips/trip.validation";
import type { SessionUser } from "@/shared/lib/auth/session-user";

/**
 * The guest's checkout doors and the terms tick (rule 8.7): each passes the
 * use case where the tick came from, taken from the request (the first
 * x-forwarded-for address and the user agent, capped), never from the
 * browser's body. A trip-page payment without the tick passes no record,
 * so prepareCheckout asks for it while the trip has none.
 */

const mocks = vi.hoisted(() => ({
  headers: new Headers(),
  startCheckoutFlow: vi.fn(async () => ({ url: "https://checkout.stripe.test/s" })),
  startInstantBookFlow: vi.fn(async () => ({ url: "https://checkout.stripe.test/s", tripId: "t" })),
  runUseCase: vi.fn(async () => ({ tripId: "t", number: 1 })),
}));

const GUEST: SessionUser = {
  id: "guest-1",
  email: "guest@kos.test",
  name: "Guest",
  firstName: null,
  lastName: null,
  profileImage: null,
  phoneNumber: null,
  phoneVerified: false,
  emailVerified: true,
  roles: [],
  isStaff: false,
  isAdmin: false,
  isSuperAdmin: false,
  isBroker: false,
  isOwner: false,
  isCaptain: false,
  isCrew: false,
};

vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("next/headers", () => ({ headers: async () => mocks.headers }));
vi.mock("@/shared/lib/utils/auth-utils", () => ({ assertSignedIn: async () => GUEST }));
vi.mock("@/features/trips/trip-access", () => ({
  assertMyTrip: async (tripId: string) => ({ user: GUEST, tripId, customerId: "c" }),
}));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: mocks.runUseCase }));
vi.mock("@/features/trips/use-cases", () => ({ requestToBook: { name: "requestToBook" } }));
vi.mock("./use-cases", () => ({
  startCheckoutFlow: mocks.startCheckoutFlow,
  startInstantBookFlow: mocks.startInstantBookFlow,
  fulfillCheckoutFlow: vi.fn(),
}));

const { requestToBook, startInstantBook, startMyCheckout } = await import("./checkout.data");

const TRIP = "0d7c2a91-3e4b-4f6a-8b1c-2d3e4f5a6b7c";
const BOOKING = {
  boat: {
    boatId: "5b0f3a2e-8f9c-4d1a-9a57-0c2d3e4f5a6b",
    startsAt: "2026-12-05T15:00:00.000Z",
    endsAt: "2026-12-05T19:00:00.000Z",
    guestCount: 6,
  },
  expectedTotalCents: 103_990,
  termsAgreed: true,
  terms: { ip: "6.6.6.6", userAgent: "forged" },
};

/** The use case input a mocked flow was handed. */
const inputOf = (fn: { mock: { calls: unknown[][] } }, arg = 0) =>
  fn.mock.calls[0][arg] as Record<string, unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.headers = new Headers({
    "x-forwarded-for": " 203.0.113.7 , 10.0.0.1",
    "user-agent": "Mozilla/5.0 (iPhone)",
  });
});

describe("startMyCheckout (the trip page's Pay)", () => {
  it("passes the request's address and browser with the tick", async () => {
    await startMyCheckout(TRIP, "DEPOSIT", 50_000, true);
    expect(inputOf(mocks.startCheckoutFlow)).toEqual({
      tripId: TRIP,
      option: "DEPOSIT",
      shownCents: 50_000,
      terms: { ip: "203.0.113.7", userAgent: "Mozilla/5.0 (iPhone)" },
    });
  });

  it("refuses without the amount on the button, saying to refresh", async () => {
    // Undefined: a page left open since before an update to the site.
    for (const shown of [undefined, null, "$500"]) {
      await expect(startMyCheckout(TRIP, "DEPOSIT", shown, true)).rejects.toThrow(SEE_THE_PRICE);
    }
    await expect(startMyCheckout(TRIP, "DEPOSIT", -1, true)).rejects.toThrow();
    expect(mocks.startCheckoutFlow).not.toHaveBeenCalled();
  });

  it("passes no record without the tick", async () => {
    for (const agreed of [undefined, false]) {
      mocks.startCheckoutFlow.mockClear();
      await startMyCheckout(TRIP, "BALANCE", 50_000, agreed);
      expect(inputOf(mocks.startCheckoutFlow).terms).toBeNull();
    }
  });

  it("refuses a tick that isn't a yes or no", async () => {
    await expect(startMyCheckout(TRIP, "DEPOSIT", 50_000, "yes")).rejects.toThrow();
    expect(mocks.startCheckoutFlow).not.toHaveBeenCalled();
  });

  it("stores an unknown address as none, and caps what the browser sends", async () => {
    mocks.headers = new Headers({ "user-agent": "x".repeat(800) });
    await startMyCheckout(TRIP, "FULL", 50_000, true);
    expect(inputOf(mocks.startCheckoutFlow).terms).toEqual({
      ip: null,
      userAgent: "x".repeat(500),
    });

    mocks.startCheckoutFlow.mockClear();
    mocks.headers = new Headers({ "x-forwarded-for": "a".repeat(150) });
    await startMyCheckout(TRIP, "FULL", 50_000, true);
    expect(inputOf(mocks.startCheckoutFlow).terms).toEqual({
      ip: "a".repeat(100),
      userAgent: null,
    });
  });
});

describe("request to book and Instant Book", () => {
  it("say to refresh when the page sends no price: it was open before an update", async () => {
    const { expectedTotalCents: _, ...old } = BOOKING;
    await expect(requestToBook(old)).rejects.toThrow(SEE_THE_PRICE);
    await expect(startInstantBook(old)).rejects.toThrow(SEE_THE_PRICE);
    expect(mocks.runUseCase).not.toHaveBeenCalled();
    expect(mocks.startInstantBookFlow).not.toHaveBeenCalled();
  });

  it("refuse a booking without the tick", async () => {
    const unticked = { ...BOOKING, termsAgreed: false };
    await expect(requestToBook(unticked)).rejects.toThrow();
    await expect(startInstantBook(unticked)).rejects.toThrow();
    expect(mocks.runUseCase).not.toHaveBeenCalled();
    expect(mocks.startInstantBookFlow).not.toHaveBeenCalled();
  });

  it("record the tick from the request, not the body", async () => {
    const fromRequest = { ip: "203.0.113.7", userAgent: "Mozilla/5.0 (iPhone)" };

    await requestToBook(BOOKING);
    const requested = inputOf(mocks.runUseCase, 1);
    expect(requested.terms).toEqual(fromRequest);
    expect(requested).not.toHaveProperty("termsAgreed");

    // Instant Book is paid in full (rule 8.2), whatever the browser asks for.
    await startInstantBook({ ...BOOKING, option: "DEPOSIT" });
    const instant = inputOf(mocks.startInstantBookFlow);
    expect(instant.option).toBe("FULL");
    expect(instant.terms).toEqual(fromRequest);
    expect(instant).not.toHaveProperty("termsAgreed");
  });
});
