import { describe, expect, it } from "vitest";
import { DECLINE_CHOICES, ownerCharterView } from "./owner-charter-view";
import type { OwnerAskFacts } from "./queries/owner-asks.reads";

const NOW = new Date("2026-11-02T15:00:00Z");

function facts(over: Partial<OwnerAskFacts> = {}): OwnerAskFacts {
  return {
    tripBoatId: "tb-1",
    tripId: "trip-1",
    tripNumber: 1055,
    stage: "REQUESTED",
    bookedVia: "REQUEST",
    hiddenUntilPaid: false,
    bookedAt: null,
    staffUserId: null,
    timezone: "America/New_York",
    occasion: "Anniversary",
    guestNotes: "Call me at 305-555-0000",
    guestName: "Maria Lopez",
    guestEmail: "maria@example.com",
    guestPhone: "+13055550142",
    guestPriceCents: 310_000,
    boatId: "boat-1",
    boatName: "Kismet",
    boatImage: null,
    dockInfo: "Miami Beach Marina",
    ownerAccountId: "owner-1",
    ownerName: "Bayview Charters LLC",
    ownerIsHouse: false,
    ownerPhone: "+13055550101",
    ownerSmsConsentAt: null,
    startsAt: new Date("2026-11-28T16:00:00Z"),
    endsAt: new Date("2026-11-28T20:00:00Z"),
    guestCount: 8,
    pickupLocation: null,
    ownerPayCents: 240_000,
    captainUserId: null,
    removedAt: null,
    ownerAskedAt: new Date("2026-11-02T14:00:00Z"),
    ownerAnswerDueAt: new Date("2026-11-02T15:30:00Z"),
    ownerConfirmedAt: null,
    ownerConfirmedByUserId: null,
    ownerDeclinedAt: null,
    ownerDeclineReason: null,
    ownerAnsweredVia: null,
    ...over,
  };
}

const view = (f: OwnerAskFacts, seesPay: boolean, seesGuest = true) =>
  ownerCharterView(f, { now: NOW, seesPay, seesGuest, captainName: "Dan Smith", answeredBy: null });

describe("an owner's charter, as each viewer sees it (PORTALS 4.3, 9.11)", () => {
  it("shows the Owner role what they'd earn, and a manager or the link nothing", () => {
    expect(view(facts(), true).payCents).toBe(240_000);
    expect(view(facts(), false).payCents).toBeNull();
  });

  it("shows the portal the guest's name, email and phone and the price KOS charged (A2)", () => {
    for (const seesPay of [true, false]) {
      const v = view(facts(), seesPay);
      expect(v.guest).toEqual({
        name: "Maria Lopez",
        email: "maria@example.com",
        phone: "+13055550142",
      });
      expect(v.guestPriceCents).toBe(310_000);
    }
    expect(view(facts({ guestPriceCents: null }), true).guestPriceCents).toBeNull();
  });

  it("gives the answer link the guest's first name only: no contact, no price, no pay", () => {
    const link = view(facts(), false, false);
    expect(link.guest).toEqual({ name: "Maria", email: null, phone: null });
    expect(link.guestPriceCents).toBeNull();
    expect(link.payCents).toBeNull();
    const shown = JSON.stringify(link);
    expect(shown).not.toContain("Lopez");
    expect(shown).not.toContain("maria@example.com");
    expect(shown).not.toContain("5550142");
  });

  it("never carries the guest's notes", () => {
    const shown = JSON.stringify(view(facts(), true));
    expect(shown).not.toContain("305-555-0000");
    expect(Object.keys(view(facts(), true))).not.toContain("guestNotes");
  });

  it("says when the answer is due, red in the last hour, and the captain's first name", () => {
    const v = view(facts(), true);
    expect(v.answer).toMatchObject({
      state: "WAITING",
      answerBy: "Mon 10:30 AM EST",
      dueSoon: true,
    });
    expect(v.captainFirstName).toBe("Dan");
    expect(v.place).toBe("Miami Beach Marina");
    expect(v.closed).toBe(false);
  });

  it("reads an answer already in, and a closed trip", () => {
    const yes = view(facts({ ownerConfirmedAt: NOW, ownerAnsweredVia: "PHONE" }), true);
    expect(yes.answer).toMatchObject({ state: "YES", via: "PHONE", answerBy: null });
    expect(view(facts({ stage: "CANCELLED" }), true).closed).toBe(true);
    expect(view(facts({ removedAt: NOW }), true).closed).toBe(true);
  });

  it("offers the five reasons, the first three blocking the dates by default", () => {
    expect(DECLINE_CHOICES.map((c) => [c.label, c.blocksByDefault])).toEqual([
      ["Booked elsewhere", true],
      ["Using it myself", true],
      ["Maintenance", true],
      ["Not at this price", false],
      ["Other", false],
    ]);
  });
});
