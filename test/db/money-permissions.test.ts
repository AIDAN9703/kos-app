import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import {
  addOns,
  boatAddOns,
  boatRates,
  boats,
  captainProfiles,
  events,
  ownerAccounts,
} from "@/database/schema";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { inTransaction } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeBroker,
  makeCaptain,
  makeOwner,
  makeStaff,
  RATE,
  sessionOf,
  unique,
} from "./setup";

/**
 * Money behind money permissions (staff roles spec 4, 6, 8, 9, 10), door by
 * door, for a staff role that has the rest of an admin's but not one money
 * statement (no such role exists yet, so a statement is withheld from an
 * admin's session; today's admins and super admins hold them all):
 * - Without trip:view-economics the rates editor, the boat detail, the add-on
 *   catalog and "KOS keeps this year" carry no owner's net, markup, add-on
 *   cost or vendor, and an action's answer carries none either. "Has a net"
 *   still says so, so Can't be quoted and To go live stay right.
 * - Without boat:edit-rates the rates and the margin can't be saved, and a
 *   save that sends blanked costs or nets keeps the stored ones.
 * - A captain's usual trip cost is hidden without the economics.
 * - People and the person page carry no broker rate, Zelle, owed or paid
 *   without commission:view-all.
 * - The owner page's payout setup is null without payout:view, the owner
 *   still loads, its Activity has no payouts or payout details, a save keeps
 *   the stored Zelle, and Check with Stripe is refused.
 * Written against the fixtures in ./setup and not yet run (npm run test:db).
 */

const request = vi.hoisted(() => ({
  user: null as SessionUser | null,
  /** Statements the signed-in person is treated as not holding (see the comment above). */
  withheld: {} as Record<string, string[]>,
}));

vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  type Asked = Parameters<typeof rolesCan>[1];
  const me = () => {
    if (!request.user) throw new Denied("Not authenticated", 401);
    return request.user;
  };
  const allowed = (user: SessionUser, asked: Asked) =>
    rolesCan(user.roles, asked) &&
    !Object.entries(asked).some(([key, actions]) =>
      (actions as string[]).some((a) => request.withheld[key]?.includes(a))
    );
  return {
    assertSignedIn: async () => me(),
    assertCan: async (asked: Asked) => {
      const user = me();
      if (!allowed(user, asked)) throw new Denied();
      return user;
    },
    can: (user: SessionUser, asked: Asked) => allowed(user, asked),
    hasRole: (user: SessionUser, role: Role) => user.roles.includes(role),
    authRequestHeaders: async () => new Headers(),
  };
});
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
// Each read here is its own request: React's per-request cache would hand back the first one.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));

const ratesDoor = await import("@/features/boats/boat-rates.data");
const boatDoor = await import("@/features/boats/boat.data");
const { getBoatPageExtras } = await import("@/features/boats/boat-page.data");
const addOnDoor = await import("@/features/add-ons/add-on.data");
const ownersDoor = await import("@/features/owner-accounts/owner-accounts.data");
const { refreshOwnerDirectDeposit } = await import("@/features/owner-payouts/owner-payouts.data");
const { getPersonPage, listPeoplePage } = await import("@/features/people/people.data");
const { getOwnerFaceExtras } = await import("@/features/people/owner-face.data");

const NO_ECONOMICS = { trip: ["view-economics"] };
const NO_EDIT_RATES = { boat: ["edit-rates"] };

/** An admin signed in, holding every statement but `withheld`. */
async function signIn(withheld: Record<string, string[]> = {}, roles: Role[] = ["admin"]) {
  const staff = await makeStaff(roles);
  request.user = sessionOf(staff.userId, roles);
  request.withheld = withheld;
  return staff;
}

async function rateOf(boatId: string) {
  const [rate] = await db.select().from(boatRates).where(eq(boatRates.boatId, boatId));
  return rate;
}

async function boatRow(boatId: string) {
  const [row] = await db.select().from(boats).where(eq(boats.id, boatId));
  return row;
}

/** A catalog add-on that costs KOS $20 from "Ice Co", offered on the boat at a $25 cost. */
async function offered(boatId: string) {
  return inTransaction(async (tx) => {
    const [addOn] = await tx
      .insert(addOns)
      .values({
        name: unique("Cooler"),
        defaultPriceCents: 4_500,
        defaultCostCents: 2_000,
        vendor: "Ice Co",
      })
      .returning({ id: addOns.id, name: addOns.name });
    const [row] = await tx
      .insert(boatAddOns)
      .values({ boatId, addOnId: addOn.id, priceCents: 5_000, costCents: 2_500 })
      .returning({ id: boatAddOns.id });
    return { addOnId: addOn.id, name: addOn.name, boatAddOnId: row.id };
  });
}

describe("a boat's money without trip:view-economics", () => {
  it("the rates editor has no nets or markup, says a net is there, and offers no editing", async () => {
    const { ownerAccountId } = await makeOwner();
    const { boatId } = await makeBoat({ ownerAccountId });

    await signIn();
    const full = await ratesDoor.getBoatRatesEditor(boatId);
    expect(full.rates[0]).toMatchObject({ ownerNetCents: RATE.ownerNetCents, hasOwnerNet: true });
    expect(full).toMatchObject({ economics: true, canEditRates: true });
    expect(full.markupPercent).not.toBeNull();

    await signIn(NO_ECONOMICS);
    const blank = await ratesDoor.getBoatRatesEditor(boatId);
    expect(blank.rates[0]).toMatchObject({
      ownerNetCents: null,
      hasOwnerNet: true,
      guestPriceCents: RATE.guestPriceCents,
    });
    expect(blank).toMatchObject({ markupPercent: null, economics: false, canEditRates: false });
    expect(JSON.stringify(blank)).not.toContain(String(RATE.ownerNetCents));
  });

  it("the boat detail has no markup, nets, add-on costs or vendor", async () => {
    const { ownerAccountId } = await makeOwner();
    const { boatId } = await makeBoat({ ownerAccountId });
    await offered(boatId);

    await signIn(NO_ECONOMICS);
    const detail = (await boatDoor.getBoatDetail(boatId))!;
    expect(detail.markupPercent).toBeNull();
    expect(detail.rates[0]).toMatchObject({ ownerNetCents: null, hasOwnerNet: true });
    expect(detail.boatAddOns[0]).toMatchObject({
      priceCents: 5_000,
      overrideCostCents: null,
      defaultCostCents: null,
      costCents: null,
      vendor: null,
    });

    await signIn();
    const full = (await boatDoor.getBoatDetail(boatId))!;
    expect(full.rates[0].ownerNetCents).toBe(RATE.ownerNetCents);
    expect(full.boatAddOns[0]).toMatchObject({ costCents: 2_500, vendor: "Ice Co" });
  });

  it("KOS keeps this year is blank, the rest of the year's figures aren't", async () => {
    const { boatId } = await makeBoat();
    await signIn(NO_ECONOMICS);
    const { year } = await getBoatPageExtras(boatId, "America/New_York");
    expect(year.kosKeepsCents).toBeNull();
    expect(year.trips).toBe(0);
    await signIn();
    expect((await getBoatPageExtras(boatId, "America/New_York")).year.kosKeepsCents).toBe(0);
  });
});

describe("changing a boat's margin without boat:edit-rates", () => {
  it("refuses the rates and the markup, and changes nothing", async () => {
    const { ownerAccountId } = await makeOwner();
    const { boatId } = await makeBoat({ ownerAccountId });
    const rate = await rateOf(boatId);
    const before = await boatRow(boatId);

    for (const withheld of [NO_EDIT_RATES, NO_ECONOMICS]) {
      await signIn(withheld);
      await expect(
        ratesDoor.saveBoatRates({
          boatId,
          rates: [
            {
              id: rate.id,
              unit: rate.unit,
              quantity: rate.quantity,
              ownerNetCents: 1_000,
              guestPriceCents: null,
              isActive: true,
            },
          ],
        })
      ).rejects.toBeInstanceOf(AccessDenied);
    }
    expect((await rateOf(boatId)).ownerNetCents).toBe(RATE.ownerNetCents);

    await signIn(NO_EDIT_RATES);
    for (const patch of [{ markupPercent: 40 }, { cleaningFeeCents: 9_900 }]) {
      await expect(ratesDoor.saveBoatBookingSettings({ boatId, patch })).rejects.toBeInstanceOf(
        AccessDenied
      );
    }
    const after = await boatRow(boatId);
    expect(after.markupPercent).toBe(before.markupPercent);
    expect(after.cleaningFeeCents).toBe(before.cleaningFeeCents);

    // The rest of the booking settings are still boat:edit's.
    await ratesDoor.saveBoatBookingSettings({ boatId, patch: { turnaroundMinutes: 45 } });
    expect((await boatRow(boatId)).turnaroundMinutes).toBe(45);
  });

  it("a boat save keeps each offered add-on's stored price, Included and cost, and changes the rest", async () => {
    const { boatId } = await makeBoat();
    const { addOnId, boatAddOnId } = await offered(boatId);

    await signIn(NO_EDIT_RATES);
    await boatDoor.updateBoat(boatId, {
      boatAddOns: [
        {
          id: boatAddOnId,
          addOnId,
          priceCents: 1_000,
          costCents: null,
          isComplimentary: true,
          isActive: false,
        },
      ],
    });
    const [row] = await db.select().from(boatAddOns).where(eq(boatAddOns.id, boatAddOnId));
    // The guest price is the rate card: lowering it, or Included at no charge, is boat:edit-rates'.
    expect(row).toMatchObject({
      priceCents: 5_000,
      isComplimentary: false,
      costCents: 2_500,
      isActive: false,
    });

    // An admin changes it.
    await signIn();
    await boatDoor.updateBoat(boatId, {
      boatAddOns: [
        {
          id: boatAddOnId,
          addOnId,
          priceCents: 6_000,
          costCents: 3_000,
          isComplimentary: false,
          isActive: true,
        },
      ],
    });
    const [changed] = await db.select().from(boatAddOns).where(eq(boatAddOns.id, boatAddOnId));
    expect(changed).toMatchObject({ priceCents: 6_000, costCents: 3_000 });
  });

  it("a boat save without boat:edit-rates offers a new add-on at the catalog's price, charged", async () => {
    const { boatId } = await makeBoat();
    const { addOnId, boatAddOnId } = await offered(boatId);
    // Not offered on the boat yet.
    await inTransaction((tx) => tx.delete(boatAddOns).where(eq(boatAddOns.id, boatAddOnId)));

    await signIn(NO_EDIT_RATES);
    await boatDoor.updateBoat(boatId, {
      boatAddOns: [
        { addOnId, priceCents: 0, costCents: null, isComplimentary: true, isActive: true },
      ],
    });
    const [row] = await db.select().from(boatAddOns).where(eq(boatAddOns.boatId, boatId));
    expect(row).toMatchObject({
      addOnId,
      priceCents: null,
      isComplimentary: false,
      costCents: null,
    });
  });

  it("Set owner keeps the boat's nets", async () => {
    const { ownerAccountId: from } = await makeOwner();
    const { ownerAccountId: to } = await makeOwner();
    const { boatId } = await makeBoat({ ownerAccountId: from });
    const rate = await rateOf(boatId);

    // An admin may move it (owner:move-boats); only the nets are withheld.
    await signIn(NO_EDIT_RATES);
    await ownersDoor.setBoatOwner({
      boatId,
      ownerAccountId: to,
      mode: "sale",
      nets: [{ rateId: rate.id, ownerNetCents: 1_000 }],
    });
    expect((await boatRow(boatId)).ownerAccountId).toBe(to);
    expect((await rateOf(boatId)).ownerNetCents).toBe(RATE.ownerNetCents);
  });
});

describe("the add-on catalog", () => {
  it("lists and answers without costs or vendors to a viewer without the economics", async () => {
    const { boatId } = await makeBoat();
    const { addOnId, name } = await offered(boatId);

    await signIn(NO_ECONOMICS);
    const page = await addOnDoor.listAddOns({ search: name });
    expect(page.addOns.find((a) => a.id === addOnId)).toMatchObject({
      defaultPriceCents: 4_500,
      defaultCostCents: null,
      vendor: null,
    });
    expect(page.canEditCosts).toBe(false);
    expect((await addOnDoor.listActiveAddOns()).find((a) => a.id === addOnId)).toMatchObject({
      defaultCostCents: null,
      vendor: null,
    });

    // An edit's answer carries none either, and the stored cost and vendor stay.
    const answer = await addOnDoor.updateAddOn(addOnId, {
      defaultPriceCents: 5_500,
      defaultCostCents: null,
      vendor: null,
    });
    expect(answer).toMatchObject({
      defaultPriceCents: 5_500,
      defaultCostCents: null,
      vendor: null,
    });
    const [row] = await db.select().from(addOns).where(eq(addOns.id, addOnId));
    expect(row).toMatchObject({
      defaultPriceCents: 5_500,
      defaultCostCents: 2_000,
      vendor: "Ice Co",
    });
  });

  it("keeps the cost and vendor from a viewer who sees them but can't change them", async () => {
    const { boatId } = await makeBoat();
    const { addOnId } = await offered(boatId);

    await signIn(NO_EDIT_RATES);
    const answer = await addOnDoor.updateAddOn(addOnId, {
      defaultPriceCents: 500,
      defaultCostCents: 1,
      vendor: "Other",
    });
    // The guest price is the rate card: it stays too.
    expect(answer).toMatchObject({
      defaultPriceCents: 4_500,
      defaultCostCents: 2_000,
      vendor: "Ice Co",
    });
    expect(await addOnDoor.listAddOns()).toMatchObject({
      canEditCosts: false,
      canEditPrices: false,
    });

    const made = await addOnDoor.createAddOn({
      name: unique("Paddleboard"),
      defaultPriceCents: 100,
      defaultCostCents: 900,
      vendor: "Board Co",
    });
    expect(made).toMatchObject({ defaultPriceCents: null, defaultCostCents: null, vendor: null });

    await signIn();
    expect(await addOnDoor.listAddOns()).toMatchObject({
      canEditCosts: true,
      canEditPrices: true,
    });
    const changed = await addOnDoor.updateAddOn(addOnId, {
      defaultPriceCents: 5_000,
      defaultCostCents: 2_200,
    });
    expect(changed).toMatchObject({ defaultPriceCents: 5_000, defaultCostCents: 2_200 });
  });

  it("is deleted only with boat:delete, as a boat; Operations switch one off instead", async () => {
    const { boatId } = await makeBoat();
    const { addOnId } = await offered(boatId);
    const stored = async () => db.select().from(addOns).where(eq(addOns.id, addOnId));

    await signIn({}, ["ops"]);
    expect((await addOnDoor.listAddOns()).canDelete).toBe(false);
    await expect(addOnDoor.deleteAddOn(addOnId)).rejects.toBeInstanceOf(AccessDenied);
    expect(await stored()).toHaveLength(1);
    await addOnDoor.updateAddOn(addOnId, { isActive: false });
    expect((await stored())[0].isActive).toBe(false);

    await signIn();
    expect((await addOnDoor.listAddOns()).canDelete).toBe(true);
    await addOnDoor.deleteAddOn(addOnId);
    expect(await stored()).toEqual([]);
  });
});

describe("a captain's usual trip cost", () => {
  it("is hidden on their page without the economics, and shown to an admin", async () => {
    const captain = await makeCaptain();
    await signIn(NO_ECONOMICS);
    const hidden = await getPersonPage(captain.userId);
    if (!("page" in hidden)) throw new Error("redirected");
    expect(hidden.page.captain).toMatchObject({ defaultTripCostCents: null, tripCost: "hidden" });
    expect(JSON.stringify(hidden.page)).not.toContain("25000");

    await signIn();
    const shown = await getPersonPage(captain.userId);
    if (!("page" in shown)) throw new Error("redirected");
    expect(shown.page.captain).toMatchObject({ defaultTripCostCents: 25_000, tripCost: "edit" });
  });

  it("can't be changed without the economics; the rest of their details can", async () => {
    const { updateCaptainDetails } = await import("@/features/profiles/profiles.data");
    const captain = await makeCaptain();
    await signIn(NO_ECONOMICS);
    await expect(
      updateCaptainDetails(captain.userId, { defaultTripCostCents: 1_000 })
    ).rejects.toBeInstanceOf(AccessDenied);
    await updateCaptainDetails(captain.userId, { maxPassengers: 6 });
    const [row] = await db
      .select()
      .from(captainProfiles)
      .where(eq(captainProfiles.userId, captain.userId));
    expect(row).toMatchObject({ defaultTripCostCents: 25_000, maxPassengers: 6 });
  });
});

describe("a broker's money on People and the person page", () => {
  it("is blank without commission:view-all; the panel and the list still show", async () => {
    const broker = await makeBroker({ rateBps: 2_000 });

    await signIn({ commission: ["view-all"] });
    const list = await listPeoplePage({ pill: "broker", text: broker.name });
    expect(list.money.commissions).toBe(false);
    expect(list.rows.find((r) => r.brokerId === broker.brokerId)?.brokerInfo).toMatchObject({
      commissionBps: null,
      owedCents: null,
      paidThisYearCents: null,
    });
    const result = await getPersonPage(broker.userId);
    if (!("page" in result)) throw new Error("redirected");
    expect(result.page.brokerPanel).toMatchObject({
      show: "earns",
      money: false,
      rateBps: null,
      zelleContact: null,
      totals: null,
      owedCents: null,
      paidThisYearCents: null,
    });
    expect(JSON.stringify(result.page)).not.toContain("3055550142");

    await signIn();
    const full = await getPersonPage(broker.userId);
    if (!("page" in full)) throw new Error("redirected");
    expect(full.page.brokerPanel).toMatchObject({ money: true, rateBps: 2_000 });
    expect((await listPeoplePage({ pill: "broker", text: broker.name })).money.commissions).toBe(
      true
    );
  });
});

describe("an owner's payout setup", () => {
  it("is null without payout:view, and the owner still loads", async () => {
    const { ownerAccountId } = await makeOwner();

    await signIn({ payout: ["view"] });
    const owner = (await ownersDoor.getOwnerAccount(ownerAccountId))!;
    expect(owner.payoutSetup).toBeNull();
    expect(owner.name).toMatch(/^Owner /);
    expect(JSON.stringify(owner)).not.toContain("owner@owners.test");

    await signIn();
    const full = (await ownersDoor.getOwnerAccount(ownerAccountId))!;
    expect(full.payoutSetup).toMatchObject({
      payoutMethod: "ZELLE",
      zelleContact: "owner@owners.test",
    });
  });

  it("its Activity has no payouts or payout details without payout:view", async () => {
    const { ownerAccountId } = await makeOwner();
    const admin = await makeStaff();
    await inTransaction((tx) =>
      tx.insert(events).values([
        {
          ownerAccountId,
          type: EVENT_TYPES.PAYOUT_RECORDED,
          actorKind: "STAFF",
          actorUserId: admin.userId,
          summary: "Zelle payout recorded: $2,400.00",
        },
        {
          ownerAccountId,
          type: EVENT_TYPES.PAYOUT_DETAILS_CHANGED,
          actorKind: "STAFF",
          actorUserId: admin.userId,
          summary: "Zelle changed to owner@owners.test",
        },
        {
          ownerAccountId,
          type: EVENT_TYPES.OWNER_MEMBER_INVITED,
          actorKind: "STAFF",
          actorUserId: admin.userId,
          summary: "Invited sam@owners.test as a Manager",
        },
      ])
    );

    await signIn({ payout: ["view"] });
    const hidden = await getOwnerFaceExtras(ownerAccountId);
    expect(hidden.timeline.map((i) => i.summary)).toEqual(["Invited sam@owners.test as a Manager"]);

    await signIn();
    const full = await getOwnerFaceExtras(ownerAccountId);
    expect(full.timeline).toHaveLength(3);
  });

  it("a save without payout:view keeps the stored Zelle; Check with Stripe is refused", async () => {
    const { ownerAccountId } = await makeOwner();
    await signIn({ payout: ["view"] });
    const name = `Owner ${unique("renamed")}`;
    await ownersDoor.updateOwnerAccount(ownerAccountId, {
      name,
      kind: "INDIVIDUAL",
      contactEmail: "",
      contactPhone: "",
      zelleContact: "",
      adminNotes: "",
    });
    const [row] = await db.select().from(ownerAccounts).where(eq(ownerAccounts.id, ownerAccountId));
    expect(row).toMatchObject({ name, zelleContact: "owner@owners.test" });

    await expect(refreshOwnerDirectDeposit(ownerAccountId)).rejects.toBeInstanceOf(AccessDenied);
  });
});
