import { describe, expect, it } from "vitest";
import type { BoatCard, PublicBoat } from "@/features/boats/boat.types";
import type { BoatBookingOptions, BookableRate } from "@/features/trips/my-trips.types";
import {
  apiRegions,
  boatPhotos,
  regionNames,
  toApiBoat,
  toApiBoatCard,
  toApiBoatList,
} from "./boat-api";

const SITE = "https://www.kosyachts.com";
const NAMES = regionNames([
  { id: "miami", name: "Miami" },
  { id: "chicago", name: "Chicago" },
]);

/** Fields a boat row has that the public must never see, smuggled in as if a read returned them. */
const PRIVATE = {
  ownerAccountId: "0f0e0d0c-0b0a-4908-8706-050403020100",
  ownerNotes: "PRIVATE owner notes",
  insuranceInfo: "PRIVATE policy 123",
  insuranceExpiry: new Date("2027-01-01T00:00:00Z"),
  registrationNumber: "PRIVATE-REG",
  markupPercent: 15,
  listingReviewNote: "PRIVATE review note",
};

function boat(patch: Partial<PublicBoat> = {}): PublicBoat {
  const row: PublicBoat = {
    id: "5d2a3c1e-7b9f-4e6a-8c1d-2f3e4a5b6c7d",
    name: "Lady Grey",
    displayTitle: "  70ft Sunseeker with crew  ",
    description: " A day on the bay. ",
    category: "YACHT",
    capacity: 13,
    yearBuilt: 2019,
    lengthFt: 70,
    bathrooms: 3,
    showers: 2,
    sleeps: 6,
    range: 300,
    features: ["Flybridge", "Sound system"],
    safetyEquipment: ["Life jackets"],
    mainImage: "https://img/main.jpg",
    galleryImages: ["https://img/main.jpg", "https://img/2.jpg", "", "https://img/3.jpg"],
    cleaningFeeCents: 25_000,
    locationLabel: "Miami Beach Marina",
    availableDestinations: ["Sandbar"],
    dockInfo: "Dock B",
    parkingInfo: "Garage",
    crewRequired: true,
    crewIncluded: false,
    dayCharter: true,
    termCharter: false,
    minimumCharterDays: null,
    instantBook: false,
    fuelIncluded: true,
    rules: "No shoes",
    specialInstructions: null,
    cancellationPolicy: null,
    minRentalHours: 4,
    advanceNoticeHours: 48,
    operatingStartMinute: 480,
    operatingEndMinute: 1200,
    turnaroundMinutes: 30,
    make: "Sunseeker",
    model: "Manhattan",
    regionId: "miami",
    timezone: "America/New_York",
    rates: [{ id: "r1", unit: "HOUR", quantity: 4, guestPriceCents: 300_000, label: null }],
    fromCents: 363_965,
    boatAddOns: [],
    ...patch,
  };
  return { ...PRIVATE, ...row } as PublicBoat;
}

function rate(patch: Partial<BookableRate> = {}): BookableRate {
  return {
    rateId: "r1",
    unit: "HOUR",
    quantity: 4,
    label: "4 hours",
    hours: 4,
    days: null,
    charterCents: 300_000,
    serviceFeeCents: 38_965,
    allInCents: 363_965,
    ...patch,
  };
}

function options(patch: Partial<BoatBookingOptions> = {}): BoatBookingOptions {
  return {
    boatId: "5d2a3c1e-7b9f-4e6a-8c1d-2f3e4a5b6c7d",
    name: "Lady Grey",
    timezone: "America/New_York",
    capacity: 13,
    instantBook: false,
    bookable: true,
    turnaroundMinutes: 30,
    minRentalHours: 4,
    advanceNoticeHours: 48,
    operatingStartMinute: 480,
    operatingEndMinute: 1200,
    cleaningFeeCents: 25_000,
    serviceFeeBps: 1_299,
    depositBps: 3_000,
    rates: [rate(), rate({ rateId: "r2", quantity: 8, label: "8 hours", allInCents: 571_945 })],
    fromCents: 363_965,
    ...patch,
  };
}

function card(patch: Partial<BoatCard> = {}): BoatCard {
  const row: BoatCard = {
    id: "5d2a3c1e-7b9f-4e6a-8c1d-2f3e4a5b6c7d",
    name: "Lady Grey",
    displayTitle: null,
    mainImage: null,
    galleryImages: ["https://img/2.jpg"],
    locationLabel: "Venetian Marina",
    capacity: 12,
    lengthFt: 52,
    instantBook: true,
    regionId: "chicago",
    fromCents: 150_000,
    startingHourlyRate: 375,
    ...patch,
  };
  return { ...PRIVATE, ...row } as BoatCard;
}

describe("toApiBoat", () => {
  it("returns exactly the public fields, and none of a boat's private ones", () => {
    const result = toApiBoat(boat(), options(), NAMES, SITE);
    expect(Object.keys(result).sort()).toEqual(
      [
        "id",
        "name",
        "title",
        "description",
        "category",
        "photos",
        "region",
        "location",
        "guests",
        "lengthFt",
        "sleeps",
        "yearBuilt",
        "make",
        "model",
        "included",
        "instantBook",
        "bookOnline",
        "fromCents",
        "rates",
        "cleaningFeeCents",
        "minRentalHours",
        "webUrl",
      ].sort()
    );
    const json = JSON.stringify(result);
    for (const value of [
      "PRIVATE",
      PRIVATE.ownerAccountId,
      "ownerNet",
      "serviceFeeBps",
      "depositBps",
      "insurance",
    ]) {
      expect(json).not.toContain(value);
    }
  });

  it("shows the boat as its page does", () => {
    expect(toApiBoat(boat(), options(), NAMES, SITE)).toMatchObject({
      title: "70ft Sunseeker with crew",
      description: "A day on the bay.",
      photos: ["https://img/main.jpg", "https://img/2.jpg", "https://img/3.jpg"],
      region: { id: "miami", name: "Miami" },
      guests: 13,
      lengthFt: 70,
      // crewRequired alone shows the "Captain & crew included" pill.
      included: { crew: true, fuel: true, features: ["Flybridge", "Sound system"] },
      fromCents: 363_965,
      webUrl: "https://www.kosyachts.com/boats/5d2a3c1e-7b9f-4e6a-8c1d-2f3e4a5b6c7d",
    });
  });

  it("prices each length all in, from the booking form's options", () => {
    const result = toApiBoat(boat(), options(), NAMES, SITE);
    expect(result.bookOnline).toBe(true);
    expect(result.rates).toEqual([
      { id: "r1", label: "4 hours", unit: "HOUR", quantity: 4, priceCents: 363_965 },
      { id: "r2", label: "8 hours", unit: "HOUR", quantity: 8, priceCents: 571_945 },
    ]);
  });

  it("offers no rates when the page would ask a question instead", () => {
    for (const o of [options({ bookable: false }), null]) {
      const result = toApiBoat(boat(), o, NAMES, SITE);
      expect(result.bookOnline).toBe(false);
      expect(result.rates).toEqual([]);
      // The "from" price still shows, as on the boat page.
      expect(result.fromCents).toBe(363_965);
    }
  });

  it("leaves blanks as null, and a boat with no region without one", () => {
    const result = toApiBoat(
      boat({
        displayTitle: "   ",
        description: null,
        regionId: null,
        crewRequired: false,
        features: [],
      }),
      options(),
      NAMES,
      `${SITE}/`
    );
    expect(result).toMatchObject({ title: null, description: null, region: null });
    expect(result.included).toEqual({ crew: false, fuel: true, features: [] });
    expect(result.webUrl).toBe(`${SITE}/boats/5d2a3c1e-7b9f-4e6a-8c1d-2f3e4a5b6c7d`);
  });
});

describe("toApiBoatCard", () => {
  it("returns exactly the card fields, the first photo it has, and the region's name", () => {
    const result = toApiBoatCard(card(), NAMES);
    expect(result).toEqual({
      id: "5d2a3c1e-7b9f-4e6a-8c1d-2f3e4a5b6c7d",
      name: "Lady Grey",
      title: null,
      photo: "https://img/2.jpg",
      region: { id: "chicago", name: "Chicago" },
      location: "Venetian Marina",
      guests: 12,
      lengthFt: 52,
      instantBook: true,
      fromCents: 150_000,
    });
  });

  it("falls back to the region's id when its name isn't known", () => {
    expect(toApiBoatCard(card({ regionId: "greece" }), NAMES).region).toEqual({
      id: "greece",
      name: "greece",
    });
  });

  it("has no photo when the boat has none", () => {
    expect(toApiBoatCard(card({ mainImage: null, galleryImages: null }), NAMES).photo).toBeNull();
  });
});

describe("toApiBoatList", () => {
  it("pages the cards and names regions from the filter and the full list", () => {
    const result = toApiBoatList({
      cards: [card(), card({ id: "b2", regionId: "greece" })],
      total: 41,
      page: 2,
      pageSize: 20,
      regions: [{ id: "chicago", name: "Chicago", boatCount: 7 }],
      names: regionNames([{ id: "greece", name: "Greece" }]),
    });
    expect(result).toMatchObject({ page: 2, pageSize: 20, total: 41, totalPages: 3 });
    expect(result.boats.map((b) => b.region?.name)).toEqual(["Chicago", "Greece"]);
    expect(result.regions).toEqual([{ id: "chicago", name: "Chicago", boatCount: 7 }]);
  });

  it("has no pages when nothing matches", () => {
    const result = toApiBoatList({
      cards: [],
      total: 0,
      page: 1,
      pageSize: 20,
      regions: [],
      names: new Map(),
    });
    expect(result).toMatchObject({ boats: [], total: 0, totalPages: 0 });
  });
});

describe("apiRegions", () => {
  it("offers regions that are on and have live boats, in their order, with counts only", () => {
    expect(
      apiRegions([
        { id: "miami", name: "Miami", isActive: true, liveBoatCount: 156 },
        { id: "chicago", name: "Chicago", isActive: false, liveBoatCount: 7 },
        { id: "greece", name: "Greece", isActive: true, liveBoatCount: 0 },
        { id: "connecticut", name: "Connecticut", isActive: true, liveBoatCount: 10 },
      ])
    ).toEqual([
      { id: "miami", name: "Miami", boatCount: 156 },
      { id: "connecticut", name: "Connecticut", boatCount: 10 },
    ]);
  });
});

describe("boatPhotos", () => {
  it("puts the main photo first and drops blanks and repeats", () => {
    expect(boatPhotos("a", ["b", "a", " ", "c", "b"])).toEqual(["a", "b", "c"]);
    expect(boatPhotos(null, null)).toEqual([]);
  });
});
