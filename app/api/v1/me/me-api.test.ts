import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountUser } from "@/features/profile/profile.types";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";

/** The app's signed-in routes (docs/MOBILE.md), over mocked doors. */

const m = vi.hoisted(() => ({
  getMyAccount: vi.fn(),
  updateMyAccount: vi.fn(),
  listMyTrips: vi.fn(),
}));
vi.mock("@/features/profile/profile.data", () => ({
  getMyAccount: m.getMyAccount,
  updateMyAccount: m.updateMyAccount,
}));
vi.mock("@/features/trips/my-trips.data", () => ({ listMyTrips: m.listMyTrips }));

const { GET, PATCH } = await import("./route");

const ACCOUNT = {
  id: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  firstName: "Ana",
  lastName: "Reyes",
  email: "ana@example.com",
  emailVerified: true,
  phoneNumber: null,
  phoneVerified: false,
  profileImage: null,
  username: "ana",
  bio: null,
  address: null,
  city: null,
  state: null,
  postalCode: null,
  country: null,
  createdAt: new Date("2026-09-14T15:00:00Z"),
} as AccountUser;

const patch = (body: unknown) =>
  PATCH(
    new NextRequest("http://localhost/api/v1/me", {
      method: "PATCH",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    })
  );

beforeEach(() => {
  vi.resetAllMocks();
  m.getMyAccount.mockResolvedValue(ACCOUNT);
  m.listMyTrips.mockResolvedValue([]);
});

describe("GET /api/v1/me", () => {
  it("returns the signed-in person", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      firstName: "Ana",
      email: "ana@example.com",
      points: { balance: 0 },
      memberSince: "2026-09-14T15:00:00.000Z",
    });
  });

  it("is a 401 when nobody is signed in", async () => {
    m.getMyAccount.mockRejectedValue(new AccessDenied("Not authenticated", 401));
    const res = await GET();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ success: false, error: "Not authenticated" });
  });
});

describe("PATCH /api/v1/me", () => {
  it("saves what the app may change, then returns the person", async () => {
    const res = await patch({ firstName: "Ana María", city: "Miami" });
    expect(res.status).toBe(200);
    expect(m.updateMyAccount).toHaveBeenCalledWith({ firstName: "Ana María", city: "Miami" });
  });

  it("refuses the email (changed with codes) without saving anything", async () => {
    const res = await patch({ firstName: "Ana", email: "new@example.com" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(
      "The app can change your name, phone, city and about you."
    );
    expect(m.updateMyAccount).not.toHaveBeenCalled();
  });

  it("passes on the profile's own field errors", async () => {
    m.updateMyAccount.mockRejectedValue(
      new InvalidFields({ phoneNumber: ["Enter a valid phone number."] })
    );
    const res = await patch({ phoneNumber: "12" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: "Enter a valid phone number.",
      fieldErrors: { phoneNumber: ["Enter a valid phone number."] },
    });
  });

  it("is a 401 when nobody is signed in", async () => {
    m.updateMyAccount.mockRejectedValue(new AccessDenied("Not authenticated", 401));
    expect((await patch({ city: "Miami" })).status).toBe(401);
  });
});
