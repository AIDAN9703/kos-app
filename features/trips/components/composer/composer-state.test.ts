import { describe, expect, it } from "vitest";
import type { ComposerVM } from "../../trip-page.types";
import {
  boatReady,
  customerInput,
  emptyBoat,
  hasExtras,
  initialDraft,
  previewInput,
  tripInput,
  type ComposerDraft,
} from "./composer-state";

const BOAT = "11111111-1111-4111-8111-111111111111";
const ADD_ON = "22222222-2222-4222-8222-222222222222";
const START = "2026-11-07T15:00:00.000Z";
const END = "2026-11-07T19:00:00.000Z";

function data(over: Partial<ComposerVM> = {}): ComposerVM {
  return {
    inquiry: null,
    customer: null,
    prefill: { boat: null, startsAt: null, endsAt: null, guestCount: null, occasion: null, channel: "PHONE" },
    addOns: [],
    brokers: [],
    viewer: {
      userId: "u1",
      basePath: "/admin/trips",
      canAssign: true,
      canSeeEconomics: true,
      canSetOwnerPay: true,
      maxDiscountBps: null,
    },
    policy: { serviceFeeBps: 399, depositBps: 5000, quoteHoldHours: 48 },
    ...over,
  };
}

function draft(over: Partial<ComposerDraft> = {}): ComposerDraft {
  return {
    ...initialDraft(data()),
    boats: [emptyBoat({ boatId: BOAT, startsAt: START, endsAt: END, guests: "6" })],
    ...over,
  };
}

describe("initialDraft", () => {
  it("starts from the inquiry's customer, boat, day and guests", () => {
    const d = initialDraft(
      data({
        customer: { id: "c1", name: "Maria", email: "maria@example.com", phone: null },
        prefill: {
          boat: { id: BOAT, name: "Azimut 55", timezone: "America/New_York", capacity: 12 },
          startsAt: new Date(START),
          endsAt: new Date(END),
          guestCount: 8,
          occasion: "Birthday",
          channel: "EMAIL",
        },
      })
    );
    expect(d.customer).toEqual({ kind: "known", id: "c1", name: "Maria", email: "maria@example.com", phone: null });
    expect(d.boats).toHaveLength(1);
    expect(d.boats[0]).toMatchObject({ boatId: BOAT, startsAt: START, endsAt: END, guests: "8" });
    expect(d.boats[0].boat?.timezone).toBe("America/New_York");
    expect(d.channel).toBe("EMAIL");
    expect(d.occasion).toBe("Birthday");
  });

  it("starts blank for a new guest", () => {
    const d = initialDraft(data());
    expect(d.customer).toEqual({ kind: "new", name: "", email: "", phone: "" });
    expect(boatReady(d.boats[0])).toBe(false);
  });
});

describe("previewInput", () => {
  it("prices a boat from its rate, with the boat's cleaning and owner pay from the net", () => {
    const input = previewInput(draft(), true);
    expect(input.boats).toEqual([
      {
        boatId: BOAT,
        startsAt: START,
        endsAt: END,
        guestCount: 6,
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
          emptyBoat({
            boatId: BOAT,
            startsAt: START,
            endsAt: END,
            guests: "6",
            priceMode: "hand",
            charter: "1,500",
            cleaning: "0",
            ownerPay: "900",
          }),
        ],
      }),
      true
    );
    expect(typed.boats[0]).toMatchObject({
      charterUnitCents: 150_000,
      useRate: undefined,
      cleaningCents: 0,
      ownerPayCents: 90_000,
    });
    const blank = previewInput(
      draft({ boats: [emptyBoat({ boatId: BOAT, startsAt: START, endsAt: END, priceMode: "hand" })] }),
      true
    );
    expect(blank.boats[0]).toMatchObject({ charterUnitCents: undefined, useRate: false });
  });

  it("never sends owner pay for someone who can't set it", () => {
    const input = previewInput(
      draft({ boats: [emptyBoat({ boatId: BOAT, startsAt: START, endsAt: END, ownerPay: "900" })] }),
      false
    );
    expect(input.boats[0].ownerPayCents).toBeUndefined();
  });

  it("leaves out boats that can't be priced yet and places add-ons on theirs", () => {
    const d = draft({
      boats: [
        emptyBoat({ boatId: "", startsAt: START, endsAt: END }),
        emptyBoat({
          boatId: BOAT,
          startsAt: START,
          endsAt: END,
          addOns: [{ key: "a", addOnId: ADD_ON, label: "", quantity: "2", unit: "" }],
        }),
      ],
      discount: "100",
      other: [{ key: "o", label: "Photographer", amount: "250" }],
    });
    const input = previewInput(d, true);
    expect(input.boats).toHaveLength(1);
    expect(input.addOns).toEqual([
      { boatIndex: 0, addOnId: ADD_ON, label: undefined, quantity: 2, unitCents: undefined },
    ]);
    expect(input.discountCents).toBe(10_000);
    expect(input.other).toEqual([{ label: "Photographer", cents: 25_000 }]);
  });
});

describe("tripInput", () => {
  it("is createTrip's input without the customer, with the send choice", () => {
    const t = tripInput(draft({ occasion: "Birthday" }), {
      canSetOwnerPay: true,
      priced: true,
      send: { email: true, sms: false, holdHours: 48 },
      acknowledgeWarnings: false,
    });
    expect(t.boats).toEqual([
      { boatId: BOAT, startsAt: START, endsAt: END, guestCount: 6, pickupLocation: "" },
    ]);
    expect(t.price?.boats).toEqual([
      { boatIndex: 0, charterUnitCents: undefined, useRate: true, cleaningCents: undefined, ownerPayCents: undefined },
    ]);
    expect(t.send).toEqual({ email: true, sms: false, holdHours: 48 });
    expect(t.occasion).toBe("Birthday");
  });

  it("saves an unpriced trip without a price", () => {
    const t = tripInput(draft(), { canSetOwnerPay: true, priced: false, send: null, acknowledgeWarnings: true });
    expect(t.price).toBeUndefined();
    expect(t.acknowledgeWarnings).toBe(true);
  });
});

describe("customerInput and hasExtras", () => {
  it("sends a known customer by id, a new one by their details", () => {
    expect(customerInput(draft({ customer: { kind: "known", id: "c1", name: "M", email: null, phone: null } }))).toEqual({
      customerId: "c1",
    });
    expect(
      customerInput(draft({ customer: { kind: "new", name: "Maria", email: " ", phone: "+1 305 555 0100" } }))
    ).toEqual({ name: "Maria", email: null, phone: "+1 305 555 0100", source: "staff" });
  });

  it("knows when anything besides the charter is priced", () => {
    expect(hasExtras(draft())).toBe(false);
    expect(hasExtras(draft({ discount: "10" }))).toBe(true);
    expect(hasExtras(draft({ other: [{ key: "o", label: "x", amount: "" }] }))).toBe(true);
  });
});
