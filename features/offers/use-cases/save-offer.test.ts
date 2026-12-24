import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, InvalidFields } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import { offerEndsAt, offerStartsAt } from "../domain/offer-rules";
import type { OfferEmails, OfferFields, OfferRow } from "../offer.types";

/** Making and changing offers, with the database stood in. */
const m = vi.hoisted(() => ({
  order: [] as string[],
  offer: null as unknown,
  onATrip: false,
  used: 0,
  emails: null as unknown,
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
  offerEmails: async () => {
    m.order.push("emails");
    return m.emails;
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

const NO_EMAILS: OfferEmails = {
  campaigns: [],
  welcome: false,
  welcomeOn: false,
  welcomeSent: false,
};
const inCampaign = (
  status: "DRAFT" | "SCHEDULED" | "SENT",
  at: string | null = null,
  over: Partial<OfferEmails["campaigns"][number]> = {}
): OfferEmails => ({
  ...NO_EMAILS,
  campaigns: [
    {
      name: "Holiday offer",
      subject: "",
      status,
      scheduledAt: at === null ? null : new Date(at),
      resendBroadcastId: status === "DRAFT" ? null : "b_1",
      updatedAt: new Date("2026-12-22T15:00:00Z"),
      textDueAt: null,
      textFinishedAt: null,
      ...over,
    },
  ],
});
/** Out at 9 AM on December 28; it is December 23. */
const TO_GO = inCampaign("SCHEDULED", "2026-12-28T14:00:00Z");
const GOES_OUT = "“Holiday offer” is scheduled for Mon, Dec 28 with this code. Cancel it first.";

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
  m.emails = NO_EMAILS;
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
      bookBy: ["The end date can't be in the past."],
    });
    await createOffer(ctx(admin), { ...FIELDS, bookBy: "2026-12-23" }); // today still works
  });

  it("refuses a picked guest who is a broker's client, or doesn't exist", async () => {
    const pick = (id: string) =>
      createOffer(ctx(admin), { ...FIELDS, openTo: "PICKED", pickedCustomerIds: [id] });
    expect(await fieldsOf(pick("c-sam"))).toEqual({
      pickedCustomerIds: ["Sam is a broker's client and can't use promo codes."],
    });
    expect(Object.keys(await fieldsOf(pick("c-nobody")))).toEqual(["pickedCustomerIds"]);
    expect(m.insertOffer).not.toHaveBeenCalled();
    await pick("c-robin");
    expect(m.setOfferGuests).toHaveBeenCalledWith(tx, "offer-1", ["c-robin"]);
  });
});

describe("changeOffer", () => {
  it("locks the offer before it looks at its trips and emails", async () => {
    await change({ percentBps: 2000 });
    expect(m.order).toEqual(["lock", "emails", "on a trip"]);
  });

  it("refuses to change what it gives once a trip has it, field by field", async () => {
    m.onATrip = true;
    const errors = await fieldsOf(change({ percentBps: 2000, openTo: "FIRST_BOOKING" }));
    expect(Object.keys(errors)).toEqual(["percentBps", "openTo"]);
    expect(errors.percentBps[0]).toContain("HOLIDAY has been used on a trip");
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
      maxUses: ["HOLIDAY already has 4 redemptions, so the limit can't be lower than that."],
    });
    m.offer = { ...WAS, maxUses: 3 };
    await change({ maxUses: 3, name: "New Year" });
    expect(m.updateOffer).toHaveBeenCalledTimes(1);
  });

  it("keeps an old Book by when something else changes, and refuses moving it to a day gone", async () => {
    m.offer = { ...WAS, endsAt: offerEndsAt("2026-12-21") };
    await change({ bookBy: "2026-12-21", name: "New Year" });
    expect(await fieldsOf(change({ bookBy: "2026-12-22" }))).toEqual({
      bookBy: ["The end date can't be in the past."],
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
  it("deletes one that is on no trip and in no email, and says so in the history", async () => {
    await deleteOffer(ctx(admin), { offerId: "offer-1" });
    expect(m.order).toEqual(["lock", "on a trip", "emails"]);
    expect(m.deleteOffer).toHaveBeenCalledWith(tx, "offer-1");
    expect(m.logEvent.mock.calls[0][1].summary).toBe("Offer deleted: HOLIDAY, 10% off the charter");
  });

  it("refuses one that is on a trip, even a lost one", async () => {
    m.onATrip = true;
    await expect(deleteOffer(ctx(admin), { offerId: "offer-1" })).rejects.toThrow(ConflictError);
    expect(m.deleteOffer).not.toHaveBeenCalled();
  });
});

describe("an offer people were emailed", () => {
  it("keeps what it gives once a campaign or a welcome email with it went out, or one is on", async () => {
    for (const emails of [
      inCampaign("SENT"),
      inCampaign("SCHEDULED", "2026-12-23T14:00:00Z"), // on its way out now
      { ...NO_EMAILS, welcome: true, welcomeOn: true },
      { ...NO_EMAILS, welcomeSent: true }, // another offer is in it now
    ]) {
      m.emails = emails;
      expect(await fieldsOf(change({ percentBps: 500 }))).toEqual({
        percentBps: [
          "HOLIDAY has been emailed to customers, so its terms can't be changed. Deactivate it and create a new offer instead.",
        ],
      });
      await change({ name: "Holidays", bookBy: "2026-12-26" });
    }
    expect(m.updateOffer).toHaveBeenCalledTimes(4);
  });

  it("isn't held by a draft, or by a welcome email that is off and never went out", async () => {
    for (const emails of [inCampaign("DRAFT"), { ...NO_EMAILS, welcome: true }]) {
      m.emails = emails;
      await change({ percentBps: 500 });
    }
    expect(m.updateOffer).toHaveBeenCalledTimes(2);
  });

  it("still works when a scheduled campaign goes out", async () => {
    m.emails = TO_GO;
    expect(await fieldsOf(change({ percentBps: 500 }))).toEqual({ percentBps: [GOES_OUT] });
    // Its last day is already in the email, so it can't move at all.
    for (const bookBy of ["2026-12-27", "2027-01-02", "2027-01-10", null]) {
      expect(await fieldsOf(change({ bookBy }))).toEqual({ bookBy: [GOES_OUT] });
    }
    expect(await fieldsOf(change({ startsOn: "2026-12-29" }))).toEqual({ startsOn: [GOES_OUT] });
    m.used = 3;
    expect(await fieldsOf(change({ maxUses: 3 }))).toEqual({ maxUses: [GOES_OUT] });
    await expect(turnOffer(ctx(admin), { offerId: "offer-1", on: false })).rejects.toThrow(
      GOES_OUT
    );
    await expect(deleteOffer(ctx(admin), { offerId: "offer-1" })).rejects.toThrow(GOES_OUT);
    expect(m.updateOffer).not.toHaveBeenCalled();

    // One use left when it goes is enough.
    await change({ name: "Holidays", maxUses: 4 });
    expect(m.updateOffer).toHaveBeenCalledOnce();
  });

  it("still works while a campaign's texts go out with it", async () => {
    const texts = (textFinishedAt: Date | null) =>
      inCampaign("SENT", null, { textDueAt: new Date("2026-12-24T17:00:00Z"), textFinishedAt });
    const off = () => turnOffer(ctx(admin), { offerId: "offer-1", on: false });
    m.emails = texts(null);
    await expect(off()).rejects.toThrow(
      "The SMS of “Holiday offer” is going out on Thu, Dec 24 with this code. Cancel it first."
    );
    m.emails = texts(new Date("2026-12-24T18:00:00Z"));
    await off();
    expect(m.updateOffer).toHaveBeenCalledOnce();
  });

  it("has to have started by the email, not only by its texts the day after", async () => {
    m.emails = inCampaign("SCHEDULED", "2026-12-29T01:00:00Z", {
      textDueAt: new Date("2026-12-29T17:00:00Z"),
    });
    expect(await fieldsOf(change({ startsOn: "2026-12-29" }))).toEqual({
      startsOn: ["“Holiday offer” is scheduled for Mon, Dec 28 with this code. Cancel it first."],
    });
  });

  it("isn't held by a schedule Resend never confirmed, which nobody can cancel", async () => {
    const unconfirmed = (updatedAt: string) =>
      inCampaign("SCHEDULED", "2026-12-28T14:00:00Z", {
        resendBroadcastId: null,
        updatedAt: new Date(updatedAt),
      });
    const off = () => turnOffer(ctx(admin), { offerId: "offer-1", on: false });
    // Scheduled a minute ago: Resend is still being asked.
    m.emails = unconfirmed("2026-12-23T14:59:00Z");
    await expect(off()).rejects.toThrow(GOES_OUT);
    m.emails = unconfirmed("2026-12-23T14:00:00Z");
    await off();
    expect(m.updateOffer).toHaveBeenCalledOnce();
    // It may be in people's inboxes all the same, so what it gives stays.
    expect((await fieldsOf(change({ percentBps: 500 }))).percentBps[0]).toMatch(/has been emailed/);
  });

  it("can be turned off once they have all gone", async () => {
    m.emails = inCampaign("SENT");
    await turnOffer(ctx(admin), { offerId: "offer-1", on: false });
    expect(m.updateOffer).toHaveBeenCalledOnce();
  });

  it("can't be deleted once a campaign or a welcome email has it, or had it", async () => {
    const remove = () => deleteOffer(ctx(admin), { offerId: "offer-1" });
    m.emails = inCampaign("DRAFT");
    await expect(remove()).rejects.toThrow(
      "HOLIDAY is in the campaign “Holiday offer” and can't be deleted. Deactivate it instead."
    );
    m.emails = { ...NO_EMAILS, welcome: true };
    await expect(remove()).rejects.toThrow(/^HOLIDAY is in the welcome email/);
    m.emails = { ...NO_EMAILS, welcomeSent: true };
    await expect(remove()).rejects.toThrow(
      "HOLIDAY has been emailed to customers and can't be deleted. Deactivate it instead."
    );
    expect(m.deleteOffer).not.toHaveBeenCalled();
  });
});
