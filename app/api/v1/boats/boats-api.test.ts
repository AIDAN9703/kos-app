import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiBoatList } from "@/features/boats/boat-api.types";
import type { PublicBoat } from "@/features/boats/boat.types";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";

/** The app's boats API routes (docs/MOBILE.md), over mocked doors. */

const m = vi.hoisted(() => ({
  listLiveBoats: vi.fn(),
  getPublicBoat: vi.fn(),
  getBoatBookingOptions: vi.fn(),
  getRegionChoices: vi.fn(),
}));
vi.mock("@/features/search/search.data", () => ({ listLiveBoats: m.listLiveBoats }));
vi.mock("@/features/boats/boat.data", () => ({ getPublicBoat: m.getPublicBoat }));
vi.mock("@/features/payments/checkout.data", () => ({
  getBoatBookingOptions: m.getBoatBookingOptions,
}));
vi.mock("@/features/settings/regions.data", () => ({ getRegionChoices: m.getRegionChoices }));

const list = await import("./route");
const one = await import("./[id]/route");

const ID = "5d2a3c1e-7b9f-4e6a-8c1d-2f3e4a5b6c7d";
const params = (id: string) => ({ params: Promise.resolve({ id }) });

const PAGE: ApiBoatList = {
  boats: [],
  page: 1,
  pageSize: 20,
  total: 0,
  totalPages: 0,
  regions: [],
};

const BOAT = {
  id: ID,
  name: "Lady Grey",
  displayTitle: null,
  description: "A day on the bay.",
  category: "YACHT",
  capacity: 12,
  lengthFt: 52,
  sleeps: null,
  yearBuilt: 2019,
  make: null,
  model: null,
  mainImage: "https://img/main.jpg",
  galleryImages: [],
  regionId: "chicago",
  locationLabel: "Burnham Harbor",
  crewIncluded: true,
  crewRequired: true,
  fuelIncluded: false,
  features: [],
  instantBook: false,
  fromCents: 150_000,
  cleaningFeeCents: null,
  minRentalHours: null,
  // What a careless read might add: the mapper must drop it.
  ownerNotes: "PRIVATE",
} as unknown as PublicBoat;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", "https://www.kosyachts.com");
  m.getRegionChoices.mockResolvedValue([
    { id: "chicago", name: "Chicago", timezone: "America/Chicago", isActive: true },
  ]);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/v1/boats", () => {
  it("hands the query string to the door and returns its page", async () => {
    m.listLiveBoats.mockResolvedValue(PAGE);
    const res = await list.GET(
      new NextRequest("http://localhost/api/v1/boats?region=miami&guests=8")
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(PAGE);
    expect(m.listLiveBoats).toHaveBeenCalledWith({ region: "miami", guests: "8" });
  });

  it("answers a bad filter with a 400 that names the field", async () => {
    m.listLiveBoats.mockRejectedValue(
      new InvalidFields({ region: ["Pick a region: miami, chicago."] })
    );
    const res = await list.GET(new NextRequest("http://localhost/api/v1/boats?region=narnia"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: "Pick a region: miami, chicago.",
      fieldErrors: { region: ["Pick a region: miami, chicago."] },
    });
  });

  it("hides what broke behind a generic 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.listLiveBoats.mockRejectedValue(new Error("connection refused at 10.0.0.1"));
    const res = await list.GET(new NextRequest("http://localhost/api/v1/boats"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: "Couldn't load the boats." });
  });
});

describe("GET /api/v1/boats/[id]", () => {
  it("returns the boat as its page shows it, with a link to that page", async () => {
    m.getPublicBoat.mockResolvedValue(BOAT);
    m.getBoatBookingOptions.mockResolvedValue(null);
    const res = await one.GET(new NextRequest(`http://localhost/api/v1/boats/${ID}`), params(ID));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      id: ID,
      name: "Lady Grey",
      region: { id: "chicago", name: "Chicago" },
      photos: ["https://img/main.jpg"],
      bookOnline: false,
      rates: [],
      webUrl: `https://www.kosyachts.com/boats/${ID}`,
    });
    expect(JSON.stringify(body)).not.toContain("PRIVATE");
  });

  it("is a 404 for a boat that isn't live, without reading its prices", async () => {
    m.getPublicBoat.mockResolvedValue(null);
    const res = await one.GET(
      new NextRequest("http://localhost/api/v1/boats/nope"),
      params("nope")
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, error: "That boat isn't listed." });
    expect(m.getBoatBookingOptions).not.toHaveBeenCalled();
  });

  it("keeps a door's own status", async () => {
    m.getPublicBoat.mockRejectedValue(new AccessDenied("That boat doesn't exist.", 404));
    const res = await one.GET(new NextRequest(`http://localhost/api/v1/boats/${ID}`), params(ID));
    expect(res.status).toBe(404);
  });
});
