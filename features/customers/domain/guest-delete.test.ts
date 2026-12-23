import { describe, expect, it } from "vitest";
import { guestDeleteBlock, liftableGuestBlock, type GuestHistory } from "./guest-delete";

const none: GuestHistory = {
  tripsOrLeads: false,
  messages: false,
  optedOut: false,
  agreedToTexts: false,
  ownerTeam: false,
  clientOf: null,
};
const admin = { mayDeleteClient: false };
const superAdmin = { mayDeleteClient: true };

describe("guestDeleteBlock (Delete on a guest record)", () => {
  it("lets a record with nothing on it go, for an admin and a super admin", () => {
    expect(guestDeleteBlock(none, admin)).toBeNull();
    expect(guestDeleteBlock(none, superAdmin)).toBeNull();
  });

  it.each([
    [{ tripsOrLeads: true }, "They have trips or leads, so their record stays."],
    [{ messages: true }, "They've been sent emails or texts, so their record stays."],
    [{ optedOut: true }, "They asked not to be emailed or texted, so their record stays."],
    [{ agreedToTexts: true }, "They agreed to texts, so their record stays."],
    [{ ownerTeam: true }, "They're on an owner's team: remove them there first."],
  ])("keeps %o, for a super admin too", (facts, why) => {
    expect(guestDeleteBlock({ ...none, ...facts }, admin)).toBe(why);
    expect(guestDeleteBlock({ ...none, ...facts }, superAdmin)).toBe(why);
  });

  it("says the first reason only", () => {
    const all: GuestHistory = {
      tripsOrLeads: true,
      messages: true,
      optedOut: true,
      agreedToTexts: true,
      ownerTeam: true,
      clientOf: "Coastline Concierge",
    };
    expect(guestDeleteBlock(all, admin)).toBe("They have trips or leads, so their record stays.");
    expect(guestDeleteBlock({ ...all, tripsOrLeads: false }, admin)).toBe(
      "They've been sent emails or texts, so their record stays."
    );
    expect(guestDeleteBlock({ ...all, tripsOrLeads: false, messages: false }, admin)).toMatch(
      /^They asked not to be emailed or texted/
    );
  });

  it("leaves a broker's client to a super admin, and says so only when nothing else keeps them", () => {
    const client = { ...none, clientOf: "Coastline Concierge" };
    expect(guestDeleteBlock(client, admin)).toBe(
      "They're Coastline Concierge's client: a super admin can delete them."
    );
    expect(guestDeleteBlock(client, superAdmin)).toBeNull();
    expect(guestDeleteBlock({ ...client, optedOut: true }, admin)).toMatch(
      /^They asked not to be emailed or texted/
    );
  });
});

describe("liftableGuestBlock (said where Delete would be)", () => {
  it("is an owner's team or a broker's client, and only when nothing else keeps them", () => {
    expect(liftableGuestBlock({ ...none, ownerTeam: true }, superAdmin)).toBe(
      "They're on an owner's team: remove them there first."
    );
    const client = { ...none, clientOf: "Coastline Concierge" };
    expect(liftableGuestBlock(client, admin)).toBe(
      "They're Coastline Concierge's client: a super admin can delete them."
    );
    expect(liftableGuestBlock(client, superAdmin)).toBeNull();
    expect(liftableGuestBlock(none, admin)).toBeNull();
    const forGood = [
      { tripsOrLeads: true },
      { messages: true },
      { optedOut: true },
      { agreedToTexts: true },
    ];
    for (const kept of forGood) {
      expect(liftableGuestBlock({ ...client, ownerTeam: true, ...kept }, admin)).toBeNull();
    }
  });
});
