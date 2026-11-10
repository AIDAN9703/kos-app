import { describe, expect, it, vi } from "vitest";
import { commissions, events } from "@/database/schema";
import { assignInquiry, submitInquiry } from "@/features/inquiries/use-cases";
import { assignTrip } from "@/features/trips/use-cases/assign-trip";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { reserveWithoutPayment } from "@/features/trips/use-cases/reserve-without-payment";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { StaffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  eventsOf,
  linkClient,
  makeBoat,
  makeBroker,
  makeClient,
  makeOwner,
  makeStaff,
  sessionOf,
  tripWindow,
} from "./setup";

/**
 * The trip page as a broker gets it (PORTALS 5.1, 8.3, section 9): "the
 * owner" in place of the owner's name, so they can't go around KOS, and
 * their own commission only. Another broker who had the trip before a super
 * admin moved it is never named: not their commission, their rate or their
 * amount, not who brought it in, not as who acted. The lead page the same:
 * no other broker's name, no team alerts, no event data.
 */

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));

vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  return {
    assertCan: async () => {
      if (!session.user) throw new Error("Not signed in");
      return session.user;
    },
    can: (user: SessionUser, request: Parameters<typeof rolesCan>[1]) => rolesCan(user.roles, request),
  };
});

const { getTripPage } = await import("@/features/trips/trip.data");
const { getInquiryPage } = await import("@/features/inquiries/inquiries.data");

/** A trip on the boat for the client, made by `by` (the client's broker gets it). */
async function tripFor(by: StaffActor, customerId: string, boatId: string, days = 30): Promise<string> {
  const made = await runUseCase(
    createTrip,
    {
      customer: { customerId },
      boats: [{ boatId, ...tripWindow(days), guestCount: 6 }],
      channel: "PHONE",
      send: { email: false, sms: false },
    },
    by
  );
  return made.tripId;
}

describe("The trip page, as a broker", () => {
  it("names no owner, and carries no rate but their own", async () => {
    const { actor: admin } = await makeStaff();
    const me = await makeBroker({ rateBps: 1500 });
    const client = await makeClient(me.brokerId);
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    session.user = sessionOf(me.userId, ["broker"]);

    // A trip the team logged for their client: theirs.
    const theirs = await getTripPage(await tripFor(admin, client.customerId, boat.boatId));
    expect(theirs.staff?.userId).toBe(me.userId);
    expect(theirs.economics).toBeNull();
    expect(theirs.boats[0]).toMatchObject({
      ownerName: "the owner",
      ownerLabel: "the owner",
      ownerPhone: null,
      ownerAccountId: null,
    });
    // Nor who recorded the owner's answer: on a portal answer, that's the owner's own name.
    expect(theirs.boats[0]).not.toHaveProperty("ownerConfirmedBy");
  });

  it("shows only their own commission, and never names the broker who had the trip before", async () => {
    const admin = await makeStaff();
    const founder = await makeStaff(["admin", "superadmin"]);
    const before = await makeBroker({ rateBps: 2500 });
    const me = await makeBroker({ rateBps: 1500 });
    const client = await makeClient(before.brokerId);
    const boat = await makeBoat();

    // The other broker's trip, booked: their commission is written.
    const tripId = await tripFor(before.actor, client.customerId, boat.boatId);
    await runUseCase(reserveWithoutPayment, { tripId, reason: "Pays on the day" }, admin.actor);
    // An older trip's Brought by, as the data kept it.
    await inTransaction((tx) =>
      tx.insert(events).values({
        tripId,
        type: "trip.brought_by_set",
        summary: `Brought in by ${before.name}`,
        actorKind: "SYSTEM",
      })
    );

    // A super admin moves the client and the trip to me: their commission is cancelled, mine written.
    await linkClient(client.customerId, me.brokerId);
    await runUseCase(assignTrip, { tripId, staffUserId: me.userId }, founder.actor);
    const summaries = (await eventsOf(tripId, EVENT_TYPES.COMMISSION_COMPUTED)).map((e) => e.summary);
    expect(summaries).toEqual([
      `Commission for ${before.name}: 25% of the trip price`,
      `${before.name}'s commission cancelled: the trip was reassigned`,
      `Commission for ${me.name}: 15% of the trip price`,
    ]);

    session.user = sessionOf(me.userId, ["broker"]);
    const page = await getTripPage(tripId);
    expect(page.card.forBroker).toMatchObject({ label: "Your commission" });
    const types = page.timeline.map((i) => i.type);
    expect(types.filter((t) => t === EVENT_TYPES.COMMISSION_COMPUTED)).toHaveLength(1);
    expect(types).not.toContain("trip.brought_by_set");
    expect(page.timeline.find((i) => i.type === EVENT_TYPES.TRIP_CREATED)?.actorName).toBe("Another broker");
    const payload = JSON.stringify(page);
    for (const word of [before.name, before.email, "25%"]) expect(payload).not.toContain(word);

    // The team sees it all.
    session.user = sessionOf(admin.userId, ["admin"]);
    const asAdmin = JSON.stringify(await getTripPage(tripId));
    expect(asAdmin).toContain(`${before.name}'s commission cancelled`);
    expect(asAdmin).toContain(`Brought in by ${before.name}`);
  });

  it("shows no commission of theirs while another broker's stands on the trip", async () => {
    const admin = await makeStaff();
    const founder = await makeStaff(["admin", "superadmin"]);
    const agent = await makeBroker();
    const me = await makeBroker({ rateBps: 1500 });
    const client = await makeClient(me.brokerId);
    const boat = await makeBoat();
    const tripId = await tripFor(admin.actor, client.customerId, boat.boatId);
    // The old spreadsheet's fixed amount for another broker, still owed: nothing new is written.
    await inTransaction((tx) =>
      tx.insert(commissions).values({
        tripId,
        brokerId: agent.brokerId,
        role: "BROUGHT",
        amountCents: 43_210,
        rateBps: null,
        status: "OWED",
      })
    );
    await runUseCase(reserveWithoutPayment, { tripId, reason: "Pays on the day" }, founder.actor);

    session.user = sessionOf(me.userId, ["broker"]);
    const page = await getTripPage(tripId);
    expect(page.staff?.userId).toBe(me.userId);
    expect(page.card.forBroker).toBeNull();
    expect(JSON.stringify(page)).not.toContain("432.10");

    // Admins see it as the other broker's, not as the commission of the broker it's assigned to.
    session.user = sessionOf(admin.userId, ["admin"]);
    const line = (await getTripPage(tripId)).card.whereItGoes.find((l) => l.kind === "COMMISSION");
    expect(line?.label).toContain(agent.name);
    expect(line?.label).not.toContain(me.name);
    expect(line?.detail).toContain("owed");
    session.user = null;
  });
});

describe("The lead page, as a broker", () => {
  it("never names the broker who had the lead before, nor shows the team's alerts or event data", async () => {
    const founder = await makeStaff(["admin", "superadmin"]);
    const before = await makeBroker();
    const me = await makeBroker();
    const client = await makeClient(before.brokerId);

    // The other broker logs their client's lead, then a super admin moves the client and the lead to me.
    const lead = await runUseCase(
      submitInquiry,
      { customerId: client.customerId, channel: "PHONE", message: "Sunset cruise for six" },
      before.actor
    );
    await linkClient(client.customerId, me.brokerId);
    await runUseCase(
      assignInquiry,
      { inquiryId: lead.inquiryId, staffUserId: me.userId },
      founder.actor
    );

    session.user = sessionOf(me.userId, ["broker"]);
    const page = await getInquiryPage(lead.inquiryId);
    expect(page).toMatchObject({ staffUserId: me.userId, portal: "broker" });
    expect(page).not.toHaveProperty("createdByUserId");
    expect(page.timeline.length).toBeGreaterThan(0);
    expect(page.timeline.some((i) => i.actorName === "Another broker")).toBe(true);
    expect(page.timeline.map((i) => i.type)).not.toContain("team.alert");
    for (const item of page.timeline) {
      expect(Object.keys((item.data as Record<string, unknown> | null) ?? {})).toEqual(
        item.data === null ? [] : ["channel"]
      );
    }
    const payload = JSON.stringify(page);
    for (const word of [before.name, before.email, before.userId]) expect(payload).not.toContain(word);

    // The team sees who had it.
    session.user = sessionOf(founder.userId, ["admin", "superadmin"]);
    expect(JSON.stringify(await getInquiryPage(lead.inquiryId))).toContain(before.name);
    session.user = null;
  });
});
