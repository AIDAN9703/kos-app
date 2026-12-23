import { beforeEach, describe, expect, it, vi } from "vitest";
import { holdsAdminPortal, type Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";

/** The Offers doors, with the database and the session stood in: who gets in, and what they see. */
const m = vi.hoisted(() => ({
  user: null as SessionUser | null,
  runUseCase: vi.fn(),
  offerMoney: vi.fn(),
  listOfferTrips: vi.fn(),
  listOfferGuests: vi.fn(),
  summary: null as Record<string, unknown> | null,
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("@/features/app-settings/queries/policy.reads", () => ({
  getPolicy: async () => ({ serviceFeeBps: 399 }),
}));
vi.mock("./queries/offers.reads", () => ({
  listOffers: async () => [{ id: "offer-1", code: "HOLIDAY", used: 3, booked: 2 }],
  getOfferSummary: async () => m.summary,
  listOfferGuests: m.listOfferGuests,
}));
vi.mock("./queries/offer-results.reads", () => ({
  offerMoney: m.offerMoney,
  listOfferTrips: m.listOfferTrips,
}));
vi.mock("./use-cases", () => ({
  createOffer: "createOffer",
  changeOffer: "changeOffer",
  turnOffer: "turnOffer",
  deleteOffer: "deleteOffer",
}));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  type Asked = Parameters<typeof rolesCan>[1];
  const assertSignedIn = async () => {
    if (!m.user) throw new AccessDenied("Sign in first.", 401);
    return m.user;
  };
  const can = (user: SessionUser, request: Asked) => rolesCan(user.roles, request);
  return {
    assertSignedIn,
    can,
    assertCan: async (request: Asked) => {
      const user = await assertSignedIn();
      if (!can(user, request)) throw new AccessDenied();
      return user;
    },
  };
});

const data = await import("./offers.data");

const ID = "00000000-0000-4000-8000-000000000001";
const FIELDS = {
  name: "Holiday week",
  code: "holiday",
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
  openTo: "ANYONE",
  startsOn: "2026-12-20",
  bookBy: null,
  maxUses: null,
  showOnSite: false,
  pickedCustomerIds: [],
};

const signIn = (...roles: Role[]) => {
  m.user = {
    id: `staff-${roles.join("-")}`,
    email: "robin@kos.test",
    name: "Robin",
    firstName: "Robin",
    lastName: null,
    profileImage: null,
    phoneNumber: null,
    phoneVerified: false,
    emailVerified: true,
    roles,
    isStaff: holdsAdminPortal(roles),
    isAdmin: roles.includes("admin"),
    isSuperAdmin: roles.includes("superadmin"),
    isBroker: roles.includes("broker"),
    isOwner: false,
    isCaptain: false,
    isCrew: false,
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  m.summary = { id: ID, code: "HOLIDAY", used: 3, booked: 2 };
  m.offerMoney.mockResolvedValue({
    guestsSavedCents: 20_000,
    bookedCents: 180_000,
    kosKeepsCents: 9_000,
  });
  m.listOfferTrips.mockResolvedValue([{ tripId: "trip-1", guestName: "Dana" }]);
  m.listOfferGuests.mockResolvedValue([{ customerId: "c-1", name: "Dana", email: null }]);
  signIn("admin");
});

describe("reading", () => {
  it("shows an admin everything, and lets them edit", async () => {
    expect(await data.getOffersPage()).toMatchObject({ canEdit: true });
    expect(await data.getOfferPage(ID)).toMatchObject({
      canEdit: true,
      used: 3,
      booked: 2,
      money: { kosKeepsCents: 9_000 },
      trips: [{ guestName: "Dana" }],
      picked: [{ name: "Dana" }],
    });
  });

  it("shows the Marketing level the counts, and never reads the money, trips or guests", async () => {
    signIn("marketing");
    expect(await data.getOffersPage()).toMatchObject({ canEdit: false, offers: [{ used: 3 }] });
    expect(await data.getOfferPage(ID)).toEqual({
      id: ID,
      code: "HOLIDAY",
      used: 3,
      booked: 2,
      canEdit: false,
      money: null,
      trips: null,
      picked: null,
    });
    expect(m.offerMoney).not.toHaveBeenCalled();
    expect(m.listOfferTrips).not.toHaveBeenCalled();
    expect(m.listOfferGuests).not.toHaveBeenCalled();
  });

  it("refuses everyone else", async () => {
    for (const role of ["ops", "finance", "broker", "captain"] as const) {
      signIn(role);
      await expect(data.getOffersPage(), role).rejects.toThrow(AccessDenied);
      await expect(data.getOfferPage(ID), role).rejects.toThrow(AccessDenied);
    }
    m.user = null;
    await expect(data.getOffersPage()).rejects.toMatchObject({ status: 401 });
  });

  it("answers null for an offer that isn't there", async () => {
    m.summary = null;
    expect(await data.getOfferPage(ID)).toBeNull();
    expect(m.offerMoney).not.toHaveBeenCalled();
  });

  it("gives the form's facts only to who may make an offer: they show KOS's margin", async () => {
    expect(await data.getOfferFormFacts()).toEqual({ serviceFeeBps: 399 });
    signIn("marketing");
    await expect(data.getOfferFormFacts()).rejects.toThrow(AccessDenied);
  });
});

describe("changing", () => {
  const actor = { kind: "STAFF", userId: "staff-admin", roles: ["admin"] };

  it("runs each use case as the admin, with the input checked and cleaned", async () => {
    await data.createOffer(FIELDS);
    const fields = { ...FIELDS, code: "HOLIDAY" };
    expect(m.runUseCase).toHaveBeenLastCalledWith("createOffer", fields, actor);
    await data.changeOffer({ offerId: ID, fields: FIELDS });
    expect(m.runUseCase).toHaveBeenLastCalledWith("changeOffer", { offerId: ID, fields }, actor);
    await data.turnOffer({ offerId: ID, on: false });
    expect(m.runUseCase).toHaveBeenLastCalledWith("turnOffer", { offerId: ID, on: false }, actor);
    await data.deleteOffer({ offerId: ID });
    expect(m.runUseCase).toHaveBeenLastCalledWith("deleteOffer", { offerId: ID }, actor);
  });

  it("names the field that's wrong, on a change as on a new one", async () => {
    const bad = { ...FIELDS, percentBps: 9000 };
    const named = { fieldErrors: { percentBps: ["Enter a percentage from 1 to 50."] } };
    await expect(data.createOffer(bad)).rejects.toMatchObject(named);
    await expect(data.changeOffer({ offerId: ID, fields: bad })).rejects.toMatchObject(named);
    await expect(data.turnOffer({ offerId: "nope", on: true })).rejects.toThrow(InvalidFields);
  });

  it("refuses the Marketing level before looking at what was sent", async () => {
    signIn("marketing");
    await expect(data.createOffer({})).rejects.toThrow(AccessDenied);
    await expect(data.changeOffer({})).rejects.toThrow(AccessDenied);
    await expect(data.turnOffer({})).rejects.toThrow(AccessDenied);
    await expect(data.deleteOffer({})).rejects.toThrow(AccessDenied);
    expect(m.runUseCase).not.toHaveBeenCalled();
  });
});
