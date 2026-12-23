import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OfferCheck, OfferTerms } from "@/features/offers/offer.types";
import type { Role } from "@/shared/lib/auth/permissions";

/**
 * The code in the composer's live price (previewPrice) and in the trip page's price editor
 * (checkTripOffer): who it's asked for, and what comes back. Neither takes a use of the code.
 */
const m = vi.hoisted(() => ({
  user: { id: "admin-1", roles: ["admin"] as string[], isStaff: true, isBroker: false },
  checkOffer: vi.fn(),
  getTripOfferTerms: vi.fn(),
  getTrip: vi.fn(),
  reachesCustomer: vi.fn(),
  assertTripAccess: vi.fn(),
  byEmail: vi.fn(),
  byPhone: vi.fn(),
  listOnly: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/features/app-settings/queries/policy.reads", () => ({
  getPolicy: async () => ({ serviceFeeBps: 399, depositBps: 5_000 }),
}));
vi.mock("@/features/availability/queries/busy-time.reads", () => ({
  findBusyConflicts: async () => [],
}));
vi.mock("@/features/customers/queries/customers.reads", () => ({
  findCustomerByEmail: m.byEmail,
  findCustomersByPhone: m.byPhone,
  getClientBroker: async () => ({ userId: "broker-1", name: "Sam", rateBps: null }),
  clientBrokerOption: (b: unknown) => b,
}));
vi.mock("@/features/customers/queries/list-only.reads", () => ({
  isListOnlyCustomer: m.listOnly,
}));
vi.mock("@/features/customers/use-cases/broker-clients", () => ({
  reachesCustomer: m.reachesCustomer,
}));
vi.mock("@/features/add-ons/add-on.service", () => ({ addOnService: {} }));
vi.mock("@/features/inquiries/inquiry-access", () => ({ assertInquiryAccess: vi.fn() }));
vi.mock("@/features/offers/queries/offers.reads", () => ({
  checkOffer: m.checkOffer,
  getTripOfferTerms: m.getTripOfferTerms,
  getTripOfferUse: vi.fn(),
}));
vi.mock("./queries/trip-boats.reads", () => ({
  getBoatRuleFacts: async (_q: unknown, ids: string[]) =>
    new Map(ids.map((boatId) => [boatId, { ...FACTS, boatId }])),
  getBoatAskFacts: async () => new Map(),
  getTripBoat: vi.fn(),
}));
vi.mock("./queries/trip-lines.reads", () => ({ getAddOnPrices: async () => new Map() }));
vi.mock("./queries/trips.reads", () => ({
  getTrip: m.getTrip,
  findTripIdByInquiry: vi.fn(),
  resolveLegacyId: vi.fn(),
}));
vi.mock("./trip-access", () => ({ assertTripAccess: m.assertTripAccess }));
vi.mock("./use-cases", () => ({}));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  return {
    assertCan: async () => m.user,
    can: (user: { roles: Role[] }, request: Parameters<typeof rolesCan>[1]) =>
      rolesCan(user.roles, request),
  };
});

const { checkTripOffer, findTypedGuest, previewPrice } = await import("./trip.data");

const uuid = (n: number) => `5b0f3a2e-8f9c-4d1a-9a57-00000000000${n}`;
const FACTS = {
  name: "Sea Ray",
  active: true,
  regionId: "miami",
  timezone: "America/New_York",
  capacity: 12,
  minRentalHours: null,
  advanceNoticeHours: null,
  operatingStartMinute: null,
  operatingEndMinute: null,
  insuranceExpiry: null,
  instantBook: true,
  turnaroundMinutes: 30,
  ownerAccountId: "owner-1",
  ownerIsHouse: true,
  markupPercent: 15,
  cleaningFeeCents: 15_000,
  rates: [
    {
      id: "rate-4h",
      unit: "HOUR",
      quantity: 4,
      guestPriceCents: 100_000,
      ownerNetCents: null,
      isActive: true,
    },
  ],
};
const HOLIDAY: OfferTerms = {
  offerId: "offer-1",
  code: "HOLIDAY",
  percentBps: 1_000,
  amountCents: null,
  minCharterCents: null,
};
const works: OfferCheck = {
  ok: true,
  terms: HOLIDAY,
  openTo: "ANYONE",
  endsAt: null,
  note: null,
};
const starts = new Date(Date.now() + 30 * 86_400_000);
starts.setUTCHours(15, 0, 0, 0);

const preview = (o: object = {}, hours = 4) =>
  previewPrice({
    boats: [
      {
        boatId: uuid(1),
        startsAt: starts,
        endsAt: new Date(starts.getTime() + hours * 3_600_000),
        guestCount: 4,
      },
    ],
    ...o,
  });

beforeEach(() => {
  vi.clearAllMocks();
  m.user = { id: "admin-1", roles: ["admin"], isStaff: true, isBroker: false };
  m.checkOffer.mockResolvedValue(works);
  m.reachesCustomer.mockResolvedValue(true);
  m.byEmail.mockResolvedValue(null);
  m.byPhone.mockResolvedValue([]);
  m.listOnly.mockResolvedValue(false);
  m.getTripOfferTerms.mockResolvedValue(null);
  m.getTrip.mockResolvedValue({
    id: uuid(9),
    customerId: uuid(2),
    source: "PHONE",
    staffUserId: "admin-1",
    offerId: null,
  });
});

describe("the composer's live price", () => {
  it("is what it always was without a code, and asks nothing about offers", async () => {
    const p = await preview();
    expect(p.offer).toBeNull();
    expect(p.lines.map((l) => [l.kind, l.amountCents])).toEqual([
      ["CHARTER", 100_000],
      ["CLEANING", 15_000],
      ["SERVICE_FEE", 4_589],
    ]);
    expect(p.totalCents).toBe(119_589);
    expect(m.checkOffer).not.toHaveBeenCalled();
    expect(m.reachesCustomer).not.toHaveBeenCalled();
  });

  it("takes the code off, asked for this guest and who the trip goes to", async () => {
    const p = await preview({
      offerCode: " holiday ",
      customerId: uuid(2),
      staffUserId: uuid(3),
      source: "GOOGLE",
    });
    expect(p.offer).toEqual({ ok: true, code: "HOLIDAY", savesCents: 10_000, note: null });
    expect(p.offerOpenTo).toBe("ANYONE");
    expect(p.lines).toContainEqual(
      expect.objectContaining({ kind: "DISCOUNT", amountCents: -10_000 })
    );
    expect(p.totalCents).toBe(109_190);
    expect(m.checkOffer.mock.calls[0][1]).toMatchObject({
      code: "HOLIDAY",
      charterCents: 100_000,
      guest: { customerId: uuid(2) },
      trip: { id: null, source: "GOOGLE", staffUserId: uuid(3) },
    });
  });

  it("says why it doesn't work beside the price without it, and never as a warning", async () => {
    const no = { ok: false, reason: "ENDED", message: "That code ended on Dec 1." } as const;
    m.checkOffer.mockResolvedValue(no);
    const p = await preview({ offerCode: "HOLIDAY" });
    expect(p.offer).toEqual({ ...no, code: "HOLIDAY" });
    expect(p.warnings).toEqual([]);
    expect(p.totalCents).toBe(119_589);
  });

  it("has no charter to check while no boat has a price", async () => {
    const p = await preview({ offerCode: "HOLIDAY" }, 5);
    expect(m.checkOffer.mock.calls[0][1].charterCents).toBeNull();
    expect(p.offer).toMatchObject({ ok: true, savesCents: 0 });
    expect(p.lines.some((l) => l.kind === "DISCOUNT")).toBe(false);
  });

  it("asks for the guest on file a typed email or phone is, as the save would find them", async () => {
    m.byEmail.mockResolvedValue({ id: uuid(2), email: "robin@example.com", source: "website" });
    await preview({
      offerCode: "HOLIDAY",
      contact: { email: "Robin@Example.com", phone: "" },
    });
    expect(m.byEmail).toHaveBeenCalledWith({}, "robin@example.com");
    expect(m.checkOffer.mock.calls[0][1].guest).toEqual({ customerId: uuid(2) });

    // Someone else with that phone has another email, so the save makes a new guest.
    m.byEmail.mockResolvedValue(null);
    m.byPhone.mockResolvedValue([{ id: uuid(2), email: "robin@example.com", source: "website" }]);
    await preview({
      offerCode: "HOLIDAY",
      contact: { email: "dana@example.com", phone: "(305) 555-0143" },
    });
    expect(m.checkOffer.mock.calls[1][1].guest).toEqual({ customerId: null });
    await preview({ offerCode: "HOLIDAY", contact: { email: "", phone: "(305) 555-0143" } });
    expect(m.checkOffer.mock.calls[2][1].guest).toEqual({ customerId: uuid(2) });
  });

  it("asks for a broker as their own trip, and never about someone else's guest", async () => {
    m.user = { id: "broker-1", roles: ["broker"], isStaff: false, isBroker: true };
    m.reachesCustomer.mockResolvedValue(false);
    await preview({ offerCode: "HOLIDAY", customerId: uuid(2), staffUserId: uuid(3) });
    expect(m.checkOffer.mock.calls[0][1]).toMatchObject({
      guest: { customerId: null },
      trip: { staffUserId: "broker-1" },
    });
    m.byEmail.mockResolvedValue({ id: uuid(2), email: "robin@example.com", source: "website" });
    await preview({ offerCode: "HOLIDAY", contact: { email: "robin@example.com", phone: "" } });
    expect(m.checkOffer.mock.calls[1][1].guest).toEqual({ customerId: null });
  });
});

describe("a guest typed by hand, on file already", () => {
  const person = (n: number, o: object) => ({
    id: uuid(n),
    name: "Robin",
    email: null,
    phone: null,
    source: "website",
    smsConsentAt: null,
    smsOptedOutAt: null,
    ...o,
  });
  const onList = person(3, { email: "robin@example.com", source: "news" });
  const noEmail = person(2, { phone: "+13055550143" });
  const typed = { email: "robin@example.com", phone: "(305) 555-0143" };

  it("names whoever the save would put on the trip, and what says so", async () => {
    expect(await findTypedGuest(typed)).toBeNull();
    m.byEmail.mockResolvedValue(person(2, { email: "robin@example.com" }));
    expect(await findTypedGuest(typed)).toMatchObject({
      by: "email",
      guest: { id: uuid(2), name: "Robin", broker: { name: "Sam" }, listOnly: false },
    });
  });

  it("names the guest with that phone and no email over the list's record of the email", async () => {
    m.byEmail.mockResolvedValue(onList);
    m.listOnly.mockImplementation(async (_: unknown, id: string) => id === uuid(3));
    expect(await findTypedGuest(typed)).toMatchObject({
      by: "email",
      guest: { id: uuid(3), listOnly: true },
    });
    m.byPhone.mockResolvedValue([noEmail]);
    expect(await findTypedGuest(typed)).toMatchObject({
      by: "phone",
      guest: { id: uuid(2), listOnly: false },
    });
    // The save makes the two one, so an offer either is picked for counts.
    await preview({ offerCode: "HOLIDAY", contact: typed });
    expect(m.checkOffer.mock.calls[0][1].guest).toEqual({ customerId: uuid(2), joins: uuid(3) });
  });

  it("tells a broker of their own clients only, and nothing of whose they are", async () => {
    m.user = { id: "broker-1", roles: ["broker"], isStaff: false, isBroker: true };
    m.byPhone.mockResolvedValue([noEmail]);
    const found = await findTypedGuest({ email: "", phone: typed.phone });
    expect(found?.guest).not.toHaveProperty("broker");
    expect(found?.guest).not.toHaveProperty("listOnly");
    m.reachesCustomer.mockResolvedValue(false);
    expect(await findTypedGuest({ email: "", phone: typed.phone })).toBeNull();
  });
});

describe("the price editor's code box", () => {
  const check = (code: string) => checkTripOffer({ tripId: uuid(9), code, charterCents: 80_000 });

  it("needs trip:price on the trip, and asks for its guest and its charter", async () => {
    expect(await check("HOLIDAY")).toEqual({
      ok: true,
      terms: HOLIDAY,
      openTo: "ANYONE",
      note: null,
    });
    expect(m.assertTripAccess).toHaveBeenCalledWith(uuid(9), "price");
    expect(m.checkOffer.mock.calls[0][1]).toMatchObject({
      charterCents: 80_000,
      guest: { customerId: uuid(2) },
      trip: { id: uuid(9), source: "PHONE", staffUserId: "admin-1" },
    });
  });

  it("answers why a code doesn't work", async () => {
    m.checkOffer.mockResolvedValue({ ok: false, reason: "NOT_VALID", message: "No." });
    expect(await check("NOPE")).toEqual({ ok: false, reason: "NOT_VALID", message: "No." });
  });

  it("never checks the code the trip already has again", async () => {
    m.getTrip.mockResolvedValue({ id: uuid(9), offerId: "offer-1" });
    m.getTripOfferTerms.mockResolvedValue(HOLIDAY);
    expect(await check("holiday")).toEqual({ ok: true, terms: HOLIDAY, openTo: null, note: null });
    expect(m.checkOffer).not.toHaveBeenCalled();
  });
});
