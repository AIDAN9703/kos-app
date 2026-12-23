import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, InvalidFields } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import { offerEndsAt, offerStartsAt } from "../domain/offer-rules";
import type { OfferFields, OfferRow } from "../offer.types";

/** Making and changing offers, with the database stood in. */
const m = vi.hoisted(() => ({
  order: [] as string[],
  offer: null as unknown,
  onATrip: false,
  used: 0,
  picked: [] as string[],
  customers: [] as { customerId: string; name: string; brokersClient: boolean }[],
  insertOffer: vi.fn(),
  updateOffer: vi.fn(),
  deleteOffer: vi.fn(),
  setOfferGuests: vi.fn(),
  logEvent: vi.fn(),
}));

vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));
vi.mock("../queries/offers.reads", () => ({
  countOfferUses: async () => {
    m.order.push("count");
    return { used: m.used, booked: 0 };
  },
  offerIsOnATrip: async () => {
    m.order.push("on a trip");
    return m.onATrip;
  },
  listOfferGuests: async () => m.picked.map((customerId) => ({ customerId })),
  guestsToPick: async (_q: unknown, ids: string[]) =>
    m.customers.filter((c) => ids.includes(c.customerId)),
}));
vi.mock("../queries/offers.writes", () => ({
  lockOffer: async () => {
    m.order.push("lock");
    return m.offer;
  },
  insertOffer: m.insertOffer,
  updateOffer: m.updateOffer,
  deleteOffer: m.deleteOffer,
  setOfferGuests: m.setOfferGuests,
}));

const { changeOffer, createOffer, deleteOffer, turnOffer } = await import("./save-offer");

const tx = { name: "tx" } as unknown as Tx;
const now = new Date("2026-12-23T15:00:00Z");
const ctx = (actor: Actor): Ctx => ({ tx, actor, now, after: () => {} });
const admin: Actor = { kind: "STAFF", userId: "admin-dana", roles: ["admin"] };
const marketer: Actor = { kind: "STAFF", userId: "marketer-sam", roles: ["marketing"] };

const FIELDS: OfferFields = {
  name: "Holiday week",
  code: "HOLIDAY",
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
  openTo: "ANYONE",
  startsOn: "2026-12-20",
  bookBy: "2027-01-04",
  maxUses: 50,
  showOnSite: false,
  pickedCustomerIds: [],
};
const WAS = {
  id: "offer-1",
  name: "Holiday week",
  code: "HOLIDAY",
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
  openTo: "ANYONE",
  startsAt: offerStartsAt("2026-12-20"),
  endsAt: offerEndsAt("2027-01-04"),
  maxUses: 50,
  showOnSite: false,
  turnedOffAt: null,
} as OfferRow;

const change = (over: Partial<OfferFields>, actor = admin) =>
  changeOffer(ctx(actor), { offerId: "offer-1", fields: { ...FIELDS, ...over } });

/** The field messages it was refused with. */
async function fieldsOf(run: Promise<unknown>): Promise<Record<string, string[]>> {
  const error = await run.then(
    () => null,
    (e: unknown) => e
  );
  expect(error).toBeInstanceOf(InvalidFields);
  return (error as InvalidFields).fieldErrors;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.order = [];
  m.offer = WAS;
  m.onATrip = false;
  m.used = 0;
  m.picked = [];
  m.customers = [
    { customerId: "c-robin", name: "Robin", brokersClient: false },
    { customerId: "c-sam", name: "Sam", brokersClient: true },
  ];
  m.insertOffer.mockResolvedValue("offer-1");
  m.setOfferGuests.mockResolvedValue({ added: [], removed: [] });
});

describe("who may", () => {
  it("is for whoever may give a discount: never the Marketing level", async () => {
    await expect(createOffer(ctx(marketer), FIELDS)).rejects.toThrow(AccessDenied);
    await expect(change({}, marketer)).rejects.toThrow(AccessDenied);
    await expect(turnOffer(ctx(marketer), { offerId: "offer-1", on: false })).rejects.toThrow(
      AccessDenied
    );
    await expect(deleteOffer(ctx(marketer), { offerId: "offer-1" })).rejects.toThrow(AccessDenied);
    expect(m.order).toEqual([]);
    expect(m.insertOffer).not.toHaveBeenCalled();
  });
});

describe("createOffer", () => {
  it("saves it with whole days on the team's clock, and logs it on whoever made it", async () => {
    expect(await createOffer(ctx(admin), FIELDS)).toEqual({ offerId: "offer-1" });
    expect(m.insertOffer).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        code: "HOLIDAY",
        startsAt: new Date("2026-12-20T05:00:00.000Z"),
        endsAt: WAS.endsAt,
        createdByUserId: "admin-dana",
      })
    );
    expect(m.logEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        subjectUserId: "admin-dana",
        type: "offer.created",
        summary: "Offer made: HOLIDAY, 10% off the charter",
        data: { offerId: "offer-1", code: "HOLIDAY" },
      })
    );
  });

  it("refuses a Book by that has passed", async () => {
    expect(await fieldsOf(createOffer(ctx(admin), { ...FIELDS, bookBy: "2026-12-22" }))).toEqual({
      bookBy: ["That day has passed."],
    });
    await createOffer(ctx(admin), { ...FIELDS, bookBy: "2026-12-23" }); // today still works
  });

  it("refuses a picked guest who is a broker's client, or doesn't exist", async () => {
    const pick = (id: string) =>
      createOffer(ctx(admin), { ...FIELDS, openTo: "PICKED", pickedCustomerIds: [id] });
    expect(await fieldsOf(pick("c-sam"))).toEqual({
      pickedCustomerIds: ["Sam is a broker's client, so codes don't work for them."],
    });
    expect(Object.keys(await fieldsOf(pick("c-nobody")))).toEqual(["pickedCustomerIds"]);
    expect(m.insertOffer).not.toHaveBeenCalled();
    await pick("c-robin");
    expect(m.setOfferGuests).toHaveBeenCalledWith(tx, "offer-1", ["c-robin"]);
  });
});

describe("changeOffer", () => {
  it("locks the offer before it looks at its trips", async () => {
    await change({ percentBps: 2000 });
    expect(m.order).toEqual(["lock", "on a trip"]);
  });

  it("refuses to change what it gives once a trip has it, field by field", async () => {
    m.onATrip = true;
    const errors = await fieldsOf(change({ percentBps: 2000, openTo: "FIRST_BOOKING" }));
    expect(Object.keys(errors)).toEqual(["percentBps", "openTo"]);
    expect(errors.percentBps[0]).toContain("HOLIDAY is on a trip");
    expect(m.updateOffer).not.toHaveBeenCalled();
  });

  it("still changes its name, days, limit and place on the website, and logs only those", async () => {
    m.onATrip = true;
    m.used = 3;
    await change({ name: "New Year", bookBy: null, maxUses: 3, showOnSite: true });
    expect(m.updateOffer).toHaveBeenCalledWith(
      tx,
      "offer-1",
      expect.objectContaining({ name: "New Year", endsAt: null, maxUses: 3, showOnSite: true })
    );
    expect(m.logEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: "offer.changed",
        summary: "Offer changed: HOLIDAY (name, book by, limit, shown on the website)",
        before: { name: "Holiday week", endsAt: WAS.endsAt, maxUses: 50, showOnSite: false },
        after: { name: "New Year", endsAt: null, maxUses: 3, showOnSite: true },
      })
    );
  });

  it("refuses a limit under the uses it has, but keeps one a reopened trip went past", async () => {
    m.used = 4;
    expect(await fieldsOf(change({ maxUses: 3 }))).toEqual({
      maxUses: ["HOLIDAY is already used on 4 trips, so the limit can't be lower than that."],
    });
    m.offer = { ...WAS, maxUses: 3 };
    await change({ maxUses: 3, name: "New Year" });
    expect(m.updateOffer).toHaveBeenCalledTimes(1);
  });

  it("keeps an old Book by when something else changes, and refuses moving it to a day gone", async () => {
    m.offer = { ...WAS, endsAt: offerEndsAt("2026-12-21") };
    await change({ bookBy: "2026-12-21", name: "New Year" });
    expect(await fieldsOf(change({ bookBy: "2026-12-22" }))).toEqual({
      bookBy: ["That day has passed."],
    });
  });

  it("writes and logs nothing when nothing changes", async () => {
    await change({});
    expect(m.updateOffer).not.toHaveBeenCalled();
    expect(m.logEvent).not.toHaveBeenCalled();
  });

  it("counts guests in the history, never names them, and checks only the new ones", async () => {
    m.offer = { ...WAS, openTo: "PICKED" };
    m.picked = ["c-sam"]; // picked before a broker took them on
    m.setOfferGuests.mockResolvedValue({ added: ["c-robin"], removed: [] });
    await change({ openTo: "PICKED", pickedCustomerIds: ["c-sam", "c-robin"] });
    const [, logged] = m.logEvent.mock.calls[0];
    expect(logged.summary).toBe("Offer changed: HOLIDAY (guests)");
    expect(logged.data).toMatchObject({ guestsAdded: 1, guestsTakenOff: 0 });
    expect(JSON.stringify(logged)).not.toContain("Robin");
  });
});

describe("turnOffer", () => {
  it("turns it off and on, and does nothing when it already is", async () => {
    await turnOffer(ctx(admin), { offerId: "offer-1", on: true });
    expect(m.updateOffer).not.toHaveBeenCalled();
    await turnOffer(ctx(admin), { offerId: "offer-1", on: false });
    expect(m.updateOffer).toHaveBeenLastCalledWith(tx, "offer-1", {
      turnedOffAt: now,
      updatedAt: now,
    });
    m.offer = { ...WAS, turnedOffAt: now };
    await turnOffer(ctx(admin), { offerId: "offer-1", on: true });
    expect(m.updateOffer).toHaveBeenLastCalledWith(tx, "offer-1", {
      turnedOffAt: null,
      updatedAt: now,
    });
    expect(m.logEvent.mock.calls.map(([, e]) => e.summary)).toEqual([
      "Offer turned off: HOLIDAY",
      "Offer turned on: HOLIDAY",
    ]);
  });
});

describe("deleteOffer", () => {
  it("deletes one that is on no trip, and says so in the history", async () => {
    await deleteOffer(ctx(admin), { offerId: "offer-1" });
    expect(m.order).toEqual(["lock", "on a trip"]);
    expect(m.deleteOffer).toHaveBeenCalledWith(tx, "offer-1");
    expect(m.logEvent.mock.calls[0][1].summary).toBe("Offer deleted: HOLIDAY, 10% off the charter");
  });

  it("refuses one that is on a trip, even a lost one", async () => {
    m.onATrip = true;
    await expect(deleteOffer(ctx(admin), { offerId: "offer-1" })).rejects.toThrow(ConflictError);
    expect(m.deleteOffer).not.toHaveBeenCalled();
  });
});
