import { describe, expect, it } from "vitest";
import type { ComposerVM, PricePreview } from "../../trip-page.types";
import {
  assignDefaultLabel,
  customerInput,
  customerReady,
  defaultAssignee,
  hasExtras,
  initialDraft,
  leadInput,
  newBoat,
  pickedFromCard,
  previewInput,
  readyBoats,
  ownersToAsk,
  saveKind,
  saveTripInput,
  sendLabel,
  tripBroker,
  tripInput,
  whereItGoes,
  withSlotParams,
  type BoatDraft,
  type ComposerDraft,
  type PickedBoat,
} from "./composer-state";

const BOAT = "11111111-1111-4111-8111-111111111111";
const ADD_ON = "22222222-2222-4222-8222-222222222222";
const MIAMI = "America/New_York";
/** Who the trip goes to when nobody is picked: the viewer. */
const ME = "u1";
// Sat Nov 7 2026, 10 AM–2 PM in Miami.
const START = "2026-11-07T15:00:00.000Z";
const END = "2026-11-07T19:00:00.000Z";

const kismet: PickedBoat = {
  id: BOAT,
  name: "Kismet",
  timezone: MIAMI,
  capacity: 12,
  model: "Azimut 55",
  image: null,
  ownerName: "Bayview Marine LLC",
  ownerIsHouse: false,
  approval: "asks",
};

/** Kismet's draft with some fields typed in. */
const kismetWith = (typed: Partial<BoatDraft>): BoatDraft => ({ ...newBoat(kismet), ...typed });

function data(over: Partial<ComposerVM> = {}): ComposerVM {
  return {
    inquiry: null,
    customer: null,
    prefill: {
      boat: null,
      startsAt: null,
      endsAt: null,
      guestCount: null,
      occasion: null,
      source: "PHONE",
    },
    addOns: [],
    viewer: {
      userId: "u1",
      basePath: "/admin/trips",
      canAssign: true,
      canConfirm: true,
      canDiscount: true,
      canSeeEconomics: true,
      canSetOwnerPay: true,
      ownClientsOnly: false,
    },
    policy: { serviceFeeBps: 399, depositBps: 5000, quoteHoldHours: 48 },
    ...over,
  };
}

const lead: NonNullable<ComposerVM["inquiry"]> = {
  id: "lead-1",
  customerId: "c1",
  customerName: "Priya Shah",
  customerEmail: "priya@example.com",
  customerPhone: null,
  source: "DIRECT",
  message: "A birthday on the sandbar",
  boatName: null,
  preferredDate: "2026-11-21",
  guestCount: 12,
  budgetCents: 300_000,
  regionId: "miami",
  durationHours: 6,
  convertedTripId: null,
  assignee: null,
};

function draft(over: Partial<ComposerDraft> = {}): ComposerDraft {
  const base = initialDraft(data());
  return {
    ...base,
    slot: { date: "2026-11-07", startMinute: 600, length: 4, guests: "10", regionId: "miami" },
    boats: [newBoat(kismet)],
    ...over,
  };
}

describe("initialDraft", () => {
  it("starts from the prefilled boat's start, on its clock", () => {
    const d = initialDraft(
      data({
        customer: { id: "c1", name: "Maria", email: "maria@example.com", phone: null },
        prefill: {
          boat: { id: BOAT, name: "Kismet", timezone: MIAMI, capacity: 12 },
          startsAt: new Date(START),
          endsAt: new Date(END),
          guestCount: 8,
          occasion: "Birthday",
          source: "DIRECT",
        },
      })
    );
    expect(d.customer).toEqual({
      kind: "known",
      id: "c1",
      name: "Maria",
      email: "maria@example.com",
      phone: null,
    });
    expect(d.slot).toEqual({
      date: "2026-11-07",
      startMinute: 600,
      length: 4,
      guests: "8",
      regionId: null,
    });
    expect(d.boats).toHaveLength(1);
    expect(d.boats[0].boat).toMatchObject({
      id: BOAT,
      name: "Kismet",
      ownerName: null,
      approval: null,
    });
    expect(d.source).toBe("DIRECT");
    expect(d.occasion).toBe("Birthday");
  });

  it("starts from a lead's day, region and message", () => {
    const d = initialDraft(data({ inquiry: lead }));
    expect(d.slot).toMatchObject({
      date: "2026-11-21",
      startMinute: 600,
      length: 4,
      regionId: "miami",
    });
    expect(d.guestNotes).toBe("A birthday on the sandbar");
    expect(d.boats).toEqual([]);
  });

  it("starts blank for a new guest", () => {
    const d = initialDraft(data());
    expect(d.customer).toEqual({ kind: "new", name: "", email: "", phone: "" });
    expect(d.slot.date).toBe("");
    expect(readyBoats(d)).toEqual([]);
  });
});

describe("withSlotParams", () => {
  const prefilled = data({
    prefill: {
      boat: { id: BOAT, name: "Kismet", timezone: MIAMI, capacity: 12 },
      startsAt: new Date("2026-11-21T15:00:00Z"),
      endsAt: new Date("2026-11-21T19:00:00Z"),
      guestCount: null,
      occasion: null,
      source: "PHONE",
    },
  });

  it("takes ?start= with ?length= and ?guests= from the Calendar", () => {
    const out = withSlotParams(prefilled, {
      start: new Date("2026-11-21T19:00:00Z"),
      length: 6,
      guests: 12,
    });
    expect(out.prefill.startsAt?.toISOString()).toBe("2026-11-21T19:00:00.000Z");
    expect(out.prefill.endsAt?.toISOString()).toBe("2026-11-22T01:00:00.000Z");
    expect(out.prefill.guestCount).toBe(12);
    expect(initialDraft(out).slot).toMatchObject({
      date: "2026-11-21",
      startMinute: 840,
      length: 6,
      guests: "12",
    });
  });

  it("gives a Day the same clock time tomorrow, and a start alone four hours", () => {
    const day = withSlotParams(prefilled, {
      start: new Date("2026-11-21T15:00:00Z"),
      length: "day",
      guests: null,
    });
    expect(initialDraft(day).slot.length).toBe("day");
    const alone = withSlotParams(prefilled, {
      start: new Date("2026-11-21T14:00:00Z"),
      length: null,
      guests: null,
    });
    expect(alone.prefill.endsAt?.toISOString()).toBe("2026-11-21T18:00:00.000Z");
  });

  it("uses a lead's own length when the page gives none", () => {
    const fromLead = withSlotParams(
      { ...prefilled, inquiry: lead },
      { start: null, length: null, guests: null }
    );
    expect(initialDraft(fromLead).slot.length).toBe(6);
  });

  it("leaves the prefill alone with nothing to apply", () => {
    expect(withSlotParams(data(), { start: null, length: null, guests: null }).prefill).toEqual(
      data().prefill
    );
  });
});

describe("previewInput", () => {
  it("puts the slot on each boat's clock and prices it from the rate", () => {
    const input = previewInput(draft(), true, ME);
    expect(input.boats).toEqual([
      {
        boatId: BOAT,
        startsAt: START,
        endsAt: END,
        guestCount: 10,
        charterUnitCents: undefined,
        useRate: true,
        cleaningCents: undefined,
        ownerPayCents: undefined,
      },
    ]);
  });

  it("takes a typed price, cleaning and owner pay; a blank hand price refuses the rate", () => {
    const typed = previewInput(
      draft({
        boats: [
          kismetWith({ priceMode: "hand", charter: "1,500", cleaning: "0", ownerPay: "900" }),
        ],
      }),
      true,
      ME
    );
    expect(typed.boats[0]).toMatchObject({
      charterUnitCents: 150_000,
      useRate: undefined,
      cleaningCents: 0,
      ownerPayCents: 90_000,
    });
    const blank = previewInput(draft({ boats: [kismetWith({ priceMode: "hand" })] }), true, ME);
    expect(blank.boats[0]).toMatchObject({ charterUnitCents: undefined, useRate: false });
  });

  it("never sends owner pay for someone who can't set it", () => {
    expect(
      previewInput(draft({ boats: [kismetWith({ ownerPay: "900" })] }), false, ME).boats[0]
        .ownerPayCents
    ).toBeUndefined();
  });

  it("puts the add-ons on the first boat, with the discount and other lines", () => {
    const d = draft({
      addOns: [{ key: "a", addOnId: ADD_ON, label: "", quantity: "2", unit: "" }],
      discount: "100",
      other: [
        { key: "o", label: "Photographer", amount: "250" },
        { key: "x", label: "", amount: "" },
      ],
    });
    const input = previewInput(d, true, ME);
    expect(input.addOns).toEqual([
      { boatIndex: 0, addOnId: ADD_ON, label: undefined, quantity: 2, unitCents: undefined },
    ]);
    expect(input.discountCents).toBe(10_000);
    expect(input.other).toEqual([{ label: "Photographer", cents: 25_000 }]);
  });

  it("sends a code with the guest it's for and who the trip goes to, and nothing without one", () => {
    const known = { kind: "known" as const, id: "c1", name: "Robin", email: "", phone: "" };
    const typed = previewInput(draft({ code: " holiday ", customer: known }), true, ME);
    expect(typed).toMatchObject({ offerCode: "holiday", customerId: "c1", staffUserId: ME });
    const none = previewInput(draft({ code: "  ", customer: known }), true, ME);
    expect(Object.keys(none)).not.toContain("offerCode");
    expect(Object.keys(none)).not.toContain("customerId");
  });

  it("sends a code with the email and phone typed, for a guest who may be on file already", () => {
    const typed = { kind: "new" as const, name: "Robin", email: " robin@example.com ", phone: "" };
    const input = previewInput(draft({ code: "HOLIDAY", customer: typed }), true, ME);
    expect(input).toMatchObject({ contact: { email: "robin@example.com", phone: "" } });
    expect(Object.keys(input)).not.toContain("customerId");
    expect(Object.keys(previewInput(draft({ customer: typed }), true, ME))).not.toContain(
      "contact"
    );
  });

  it("prices nothing until there's a day and a group", () => {
    expect(previewInput(draft({ slot: { ...draft().slot, date: "" } }), true, ME).boats).toEqual(
      []
    );
    expect(previewInput(draft({ slot: { ...draft().slot, guests: "" } }), true, ME).boats).toEqual(
      []
    );
    expect(previewInput(draft({ slot: { ...draft().slot, date: "" } }), true, ME).addOns).toEqual(
      []
    );
  });

  it("gives each boat of a party its own guests, else the slot's", () => {
    const d = draft({ boats: [kismetWith({ guests: "6" }), newBoat({ ...kismet, id: "b2" })] });
    expect(readyBoats(d).map((r) => r.guests)).toEqual([6, 10]);
    expect(readyBoats(draft({ boats: [kismetWith({ guests: "6" })] }))[0].guests).toBe(10);
  });
});

describe("tripInput", () => {
  it("is createTrip's input without the customer, with the send choice", () => {
    const t = tripInput(
      draft({ occasion: "Birthday", boats: [kismetWith({ pickup: "Miami Beach Marina" })] }),
      {
        canSetOwnerPay: true,
        priced: true,
        send: { email: true, sms: false, holdHours: 48 },
        acknowledgeWarnings: false,
      }
    );
    expect(t.boats).toEqual([
      {
        boatId: BOAT,
        startsAt: START,
        endsAt: END,
        guestCount: 10,
        pickupLocation: "Miami Beach Marina",
      },
    ]);
    expect(t.price?.boats).toEqual([
      {
        boatIndex: 0,
        charterUnitCents: undefined,
        useRate: true,
        cleaningCents: undefined,
        ownerPayCents: undefined,
      },
    ]);
    expect(t.send).toEqual({ email: true, sms: false, holdHours: 48 });
    expect(t.occasion).toBe("Birthday");
    expect(t.ownerOk).toBeNull();
  });

  it("carries the owner's OK staff already have, only with a send", () => {
    const ok = { via: "TEXT" as const, note: "  Rob said yes at 11:05 AM " };
    const send = { email: true, sms: false, holdHours: 48 };
    const base = { canSetOwnerPay: true, priced: true, acknowledgeWarnings: false };
    expect(tripInput(draft(), { ...base, send, ownerOk: ok }).ownerOk).toEqual({
      via: "TEXT",
      note: "Rob said yes at 11:05 AM",
    });
    expect(
      tripInput(draft(), { ...base, send, ownerOk: { via: "PHONE", note: " " } }).ownerOk
    ).toEqual({
      via: "PHONE",
      note: null,
    });
    expect(tripInput(draft(), { ...base, send: null, ownerOk: ok }).ownerOk).toBeNull();
  });

  it("carries the code apart from the discount", () => {
    const base = { canSetOwnerPay: true, priced: true, send: null, acknowledgeWarnings: false };
    const both = tripInput(draft({ code: "HOLIDAY", discount: "50" }), base).price;
    expect(both).toMatchObject({ offerCode: "HOLIDAY", discountCents: 5_000 });
    expect(tripInput(draft(), base).price?.offerCode).toBeUndefined();
  });

  it("saves an unpriced trip without a price", () => {
    const t = tripInput(draft(), {
      canSetOwnerPay: true,
      priced: false,
      send: null,
      acknowledgeWarnings: true,
    });
    expect(t.price).toBeUndefined();
    expect(t.acknowledgeWarnings).toBe(true);
  });
});

describe("leads and the guest", () => {
  it("saves a lead with the slot, the guest and what it's about", () => {
    const d = draft({
      boats: [],
      customer: { kind: "new", name: "Priya Shah", email: "priya@example.com", phone: "" },
      occasion: " Birthday ",
      guestNotes: "",
      staffUserId: "u1",
    });
    expect(leadInput(d)).toEqual({
      customer: { name: "Priya Shah", email: "priya@example.com", phone: null, source: "staff" },
      source: "PHONE",
      preferredDate: "2026-11-07",
      durationHours: 4,
      durationDays: null,
      guestCount: 10,
      regionId: "miami",
      occasion: "Birthday",
      message: null,
      staffUserId: "u1",
    });
    const day = leadInput(draft({ slot: { ...draft().slot, date: "", length: "day" } }));
    expect(day).toMatchObject({ preferredDate: null, durationHours: null, durationDays: 1 });
  });

  it("leaves Assigned to to the server's default unless someone is picked", () => {
    const save = { canSetOwnerPay: true, priced: true, send: null, acknowledgeWarnings: false };
    expect(tripInput(draft(), save).staffUserId).toBeNull();
    expect(leadInput(draft({ boats: [] })).staffUserId).toBeNull();
    // What Save trip sends, untouched: a new trip with its guest, or the lead's trip.
    const fresh = initialDraft(data());
    expect(saveTripInput(fresh, null, save)).toMatchObject({
      customer: customerInput(fresh),
      staffUserId: null,
    });
    const fromLead = initialDraft(data({ inquiry: lead }));
    expect(saveTripInput(fromLead, "lead-1", save)).toEqual({
      inquiryId: "lead-1",
      trip: tripInput(fromLead, save),
    });
    expect(tripInput(fromLead, save).staffUserId).toBeNull();
    expect(saveTripInput(draft({ staffUserId: "u1" }), null, save)).toMatchObject({
      staffUserId: "u1",
    });
  });

  it("names who Assigned to's default is, as the server will decide it", () => {
    const coast = { userId: "u-broker", name: "Coast Charters", rateBps: 2000 };
    const client = {
      kind: "known" as const,
      id: "c1",
      name: "M",
      email: null,
      phone: null,
      broker: coast,
    };
    const kos = { ...client, broker: null };
    // KOS's guest, a new guest (their broker isn't known here), a marketplace source: the viewer.
    for (const d of [
      draft({ customer: kos }),
      draft(),
      draft({ customer: client, source: "BOATSETTER" }),
    ]) {
      expect(assignDefaultLabel(data(), d)).toBe("Me");
      expect(defaultAssignee(data(), d)).toEqual({ userId: "u1", name: "Me", broker: false });
    }
    // A broker's client: their broker.
    expect(assignDefaultLabel(data(), draft({ customer: client }))).toBe(
      "Coast Charters (their broker)"
    );
    expect(defaultAssignee(data(), draft({ customer: client }))).toEqual({
      userId: "u-broker",
      name: "Coast Charters",
      broker: true,
    });
    // A lead nobody keeps: its trip goes where a new one would.
    expect(assignDefaultLabel(data({ inquiry: lead }), draft({ customer: client }))).toBe(
      "Coast Charters (their broker)"
    );
    expect(assignDefaultLabel(data({ inquiry: lead }), draft({ customer: kos }))).toBe("Me");
    // A lead's assignee who keeps it: an admin by name, the viewer as Me, the broker as theirs.
    const ann = { userId: "u-ann", name: "Ann" };
    expect(
      assignDefaultLabel(data({ inquiry: { ...lead, assignee: ann } }), draft({ customer: client }))
    ).toBe("Ann");
    const mine = { userId: data().viewer.userId, name: "Aidan" };
    expect(
      assignDefaultLabel(
        data({ inquiry: { ...lead, assignee: mine } }),
        draft({ customer: client })
      )
    ).toBe("Me");
    const theirs = { userId: coast.userId, name: coast.name };
    expect(
      assignDefaultLabel(
        data({ inquiry: { ...lead, assignee: theirs } }),
        draft({ customer: client })
      )
    ).toBe("Coast Charters (their broker)");
  });

  it("estimates the commission only for the broker the trip goes to", () => {
    const coast = { userId: "u-broker", name: "Coast Charters", rateBps: 2000 };
    const client = {
      kind: "known" as const,
      id: "c1",
      name: "M",
      email: null,
      phone: null,
      broker: coast,
    };
    expect(tripBroker(data(), draft({ customer: client }))).toEqual(coast);
    expect(tripBroker(data(), draft({ customer: client, staffUserId: coast.userId }))).toEqual(
      coast
    );
    // A super admin gives it to an admin; a marketplace's is KOS's; KOS's guest has no broker.
    expect(tripBroker(data(), draft({ customer: client, staffUserId: "u-ann" }))).toBeNull();
    expect(tripBroker(data(), draft({ customer: client, source: "GETMYBOAT" }))).toBeNull();
    expect(tripBroker(data(), draft({ customer: { ...client, broker: null } }))).toBeNull();
    expect(
      tripBroker(
        data({ inquiry: { ...lead, assignee: { userId: "u-ann", name: "Ann" } } }),
        draft({ customer: client })
      )
    ).toBeNull();
  });

  it("sends a known customer by id, a new one by their details, and knows when they're enough", () => {
    expect(
      customerInput(
        draft({ customer: { kind: "known", id: "c1", name: "M", email: null, phone: null } })
      )
    ).toEqual({
      customerId: "c1",
    });
    const fresh = draft({
      customer: { kind: "new", name: "Maria", email: " ", phone: "+1 305 555 0100" },
    });
    expect(customerInput(fresh)).toEqual({
      name: "Maria",
      email: null,
      phone: "+1 305 555 0100",
      source: "staff",
    });
    expect(customerReady(fresh)).toBe(true);
    expect(
      customerReady(draft({ customer: { kind: "new", name: "Maria", email: "", phone: "" } }))
    ).toBe(false);
  });

  it("knows when anything besides the charter is priced", () => {
    expect(hasExtras(draft())).toBe(false);
    expect(hasExtras(draft({ discount: "10" }))).toBe(true);
    expect(hasExtras(draft({ code: "HOLIDAY" }))).toBe(true);
    expect(hasExtras(draft({ code: " " }))).toBe(false);
    expect(hasExtras(draft({ other: [{ key: "o", label: "x", amount: "" }] }))).toBe(true);
    expect(
      hasExtras(
        draft({ addOns: [{ key: "a", addOnId: ADD_ON, label: "", quantity: "1", unit: "" }] })
      )
    ).toBe(true);
  });

  it("saves a lead with no boat, sends a quote with one, and neither for a lead's trip without a boat", () => {
    expect(saveKind(draft({ boats: [] }), false)).toBe("lead");
    expect(saveKind(draft(), false)).toBe("quote");
    expect(saveKind(draft({ boats: [] }), true)).toBe("none");
  });
});

describe("sendLabel (PORTALS 9.4)", () => {
  const boat = (asksOwner: boolean, ownerLabel: string) =>
    ({ ownerIsHouse: !asksOwner, ownerLabel }) as PricePreview["boats"][number];
  it("asks an owner's boat's owner with the quote, unless staff already have the OK; never KOS fleet", () => {
    expect(sendLabel({ boats: [boat(true, "Bayview")] }, false)).toBe("Ask Bayview and send");
    expect(sendLabel({ boats: [boat(true, "Bayview")] }, true)).toBe("Send the quote");
    expect(sendLabel({ boats: [boat(false, "KOS fleet")] }, false)).toBe("Send the quote");
    expect(sendLabel({ boats: [boat(true, "Bayview"), boat(true, "Harbor Line")] }, false)).toBe(
      "Ask the owners and send"
    );
    expect(sendLabel(null, false)).toBe("Send the quote");
    expect(ownersToAsk({ boats: [boat(true, "Bayview"), boat(true, "Bayview")] })).toEqual([
      "Bayview",
    ]);
  });
});

describe("whereItGoes", () => {
  // PORTALS 8.1: Kismet for 4 hours with a Seabob, Captain Dan's $250, Coastline at 20%.
  const preview: PricePreview = {
    boats: [
      {
        index: 0,
        boatName: "Kismet",
        timezone: MIAMI,
        capacity: 12,
        ownerIsHouse: false,
        ownerLabel: "Bayview",
        rate: null,
        charter: { unitCents: 276_000, quantity: 1, fromRate: true },
        cleaningCents: 15_000,
        rateOwnerPayCents: 240_000,
      },
    ],
    lines: [
      {
        kind: "CHARTER",
        label: "Charter · Kismet",
        quantity: 1,
        unitCents: 276_000,
        amountCents: 276_000,
        boatIndex: 0,
        kosCostCents: null,
      },
      {
        kind: "CLEANING",
        label: "Cleaning · Kismet",
        quantity: 1,
        unitCents: 15_000,
        amountCents: 15_000,
        boatIndex: 0,
        kosCostCents: null,
      },
      {
        kind: "ADD_ON",
        label: "Seabob",
        quantity: 1,
        unitCents: 30_000,
        amountCents: 30_000,
        boatIndex: 0,
        kosCostCents: 20_000,
      },
      {
        kind: "SERVICE_FEE",
        label: "Service fee",
        quantity: 1,
        unitCents: 12_808,
        amountCents: 12_808,
        boatIndex: null,
        kosCostCents: null,
      },
    ],
    serviceFeeBps: 399,
    feeCents: 12_808,
    totalCents: 333_808,
    depositBps: 5000,
    depositCents: 166_904,
    offer: null,
    offerOpenTo: null,
    warnings: [],
  };

  it("matches the worked example: KOS keeps $488.08 (14.6%), and $333.81 to the broker it goes to", () => {
    const w = whereItGoes(draft(), preview, { captainEstimateCents: 25_000, brokerRateBps: null });
    expect(w.owners).toEqual([
      { key: "owner-0", label: "Owner gets", detail: "Bayview Marine LLC", amountCents: 240_000 },
    ]);
    expect(w.captain).toEqual({
      key: "captain",
      label: "Captain (est.)",
      detail: null,
      amountCents: 25_000,
    });
    expect(w.costs).toEqual([
      { key: "cost-0", label: "Seabob cost", detail: null, amountCents: 20_000 },
    ]);
    expect(w.economics).toMatchObject({
      kosKeepsCents: 48_808,
      keepsPercent: "14.6%",
      commissionCents: 0,
      lowMargin: false,
    });
    // 10% of the trip price (B42): $3,338.08 × 10%.
    const brokered = whereItGoes(draft(), preview, {
      captainEstimateCents: 25_000,
      brokerRateBps: 1000,
    });
    expect(brokered.economics).toMatchObject({
      kosKeepsCents: 48_808,
      commissionCents: 33_381,
      commissionEstimated: true,
    });
  });

  it("takes typed owner pay over the rate's net, and can't tell without either", () => {
    const typed = whereItGoes(draft({ boats: [kismetWith({ ownerPay: "3,000" })] }), preview, {
      captainEstimateCents: null,
      brokerRateBps: null,
    });
    expect(typed.owners[0].amountCents).toBe(300_000);
    expect(typed.economics?.lowMargin).toBe(true);
    expect(typed.captain).toBeNull();
    const noNet = whereItGoes(
      draft(),
      { ...preview, boats: [{ ...preview.boats[0], rateOwnerPayCents: null }] },
      {
        captainEstimateCents: null,
        brokerRateBps: null,
      }
    );
    expect(noNet.owners[0].amountCents).toBeNull();
    expect(noNet.economics).toBeNull();
  });

  it("pays a KOS fleet boat's owner nothing", () => {
    const fleet = whereItGoes(
      draft({ boats: [newBoat({ ...kismet, ownerName: null, ownerIsHouse: true })] }),
      { ...preview, boats: [{ ...preview.boats[0], ownerIsHouse: true, rateOwnerPayCents: null }] },
      { captainEstimateCents: null, brokerRateBps: null }
    );
    expect(fleet.owners[0]).toMatchObject({ detail: "KOS fleet", amountCents: 0 });
    expect(fleet.economics?.kosKeepsCents).toBe(313_808);
  });
});

describe("pickedFromCard", () => {
  it("keeps what the card knows about the boat and its owner", () => {
    expect(
      pickedFromCard({
        boatId: BOAT,
        name: "Kismet",
        image: "/k.jpg",
        model: "Azimut 55",
        capacity: 12,
        ownerName: "Bayview Marine LLC",
        ownerIsHouse: false,
        timezone: MIAMI,
        approval: "asks",
        startsAt: new Date(START),
        endsAt: new Date(END),
        quote: null,
      })
    ).toEqual({ ...kismet, image: "/k.jpg" });
  });
});
