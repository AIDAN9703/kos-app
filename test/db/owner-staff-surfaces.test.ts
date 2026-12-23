/**
 * What staff see of owner confirmation (PORTALS 7.7–7.10, 9.1–9.3, 9.7),
 * against a real database: the reads behind Needs you, Trips' Next and the
 * trip page carry where the owner's answer stands (the ask, a no, a late yes
 * that found the date taken), and staff's "Agreed to texts" on the owner face.
 * Mail goes to the outbox; texts never leave (ALLOW_REAL_SMS is never set).
 */
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { events, ownerAccounts, tripBoats } from "@/database/schema";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { sweepExpiredHolds } from "@/features/availability/use-cases/sweep-expired-holds";
import { setOwnerTextsAgreed } from "@/features/owner-accounts/use-cases";
import { awaitsOwnerOk, nextFor, type TripNextFacts } from "@/features/pipeline/domain/next-move";
import { loadTripNextExtras } from "@/features/pipeline/queries/pipeline.reads";
import { buildNeedsYouRows, waitingOnOwners } from "@/features/reports/domain/needs-you";
import { needsYouFacts } from "@/features/reports/queries/needs-you.reads";
import { ownerAnswerUrl, ownerLinkSeed } from "@/features/trips/owner-link";
import { getTripPageExtras } from "@/features/trips/queries/trip-page-extras.reads";
import { answerByLink } from "@/features/trips/use-cases/answer-owner";
import { requestToBook } from "@/features/trips/use-cases/request-to-book";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { systemActor } from "@/shared/lib/auth/actor";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeGuest,
  makeQuotedTrip,
  makeStaff,
  TOTAL_CENTS,
  tripBoatsOf,
  tripWindow,
  unique,
  TICKED,
} from "./setup";

const HOUR = 3_600_000;
const LINK = systemActor("owner-link");

beforeAll(() => {
  delete process.env.ALLOW_REAL_SMS;
});

/** 11 AM in Miami today (EST): inside texting hours. */
function daytime(): Date {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 16, 0, 0));
}

/** An owner who asks, with a contact email and phone. */
async function askingOwner(o: { texts?: boolean } = {}) {
  const name = unique("harbor");
  const [row] = await inTransaction((tx) =>
    tx
      .insert(ownerAccounts)
      .values({
        name: `Harbor ${name}`,
        payoutMethod: "ZELLE",
        zelleContact: "owner@owners.test",
        contactEmail: `${name}@owners.test`,
        contactPhone: `+1305${String(Math.floor(1_000_000 + Math.random() * 8_999_999))}`,
        smsConsentAt: o.texts ? new Date() : null,
      })
      .returning({ id: ownerAccounts.id })
  );
  const boat = await makeBoat({ ownerAccountId: row.id });
  return { ownerAccountId: row.id, boat };
}

/** A website request on the boat, made at `now`: the owner is asked at once. */
async function websiteRequest(boatId: string, now: Date) {
  const guest = await makeGuest();
  const window = tripWindow(30);
  const made = await runUseCase(
    requestToBook,
    {
      boat: { boatId, ...window, guestCount: 6 },
      addOns: [],
      expectedTotalCents: TOTAL_CENTS,
      terms: TICKED,
    },
    guest.actor,
    { now }
  );
  const [tb] = await tripBoatsOf(made.tripId);
  return { tripId: made.tripId, tripBoatId: tb.id, window };
}

async function tokenOf(tripBoatId: string): Promise<string> {
  const [tb] = await db.select().from(tripBoats).where(eq(tripBoats.id, tripBoatId));
  const seed = ownerLinkSeed(tb);
  if (!seed) throw new Error("No ask went out");
  return ownerAnswerUrl(seed).split("/o/")[1];
}

/** Needs you's rows and count for an admin, at `now`, about one trip. */
async function staffView(tripId: string, now: Date) {
  const policy = await getPolicy(db);
  const facts = await needsYouFacts(db, { userId: "nobody", viewAll: true }, now, policy, {
    economics: true,
    admin: true,
  });
  const gaps = facts.gaps.filter((g) => g.tripId === tripId);
  const options = {
    now,
    base: "/admin" as const,
    notConfirmedAlertHours: policy.notConfirmedAlertHours,
    quoteHoldHours: policy.quoteHoldHours,
    timezone: "America/New_York",
  };
  const rows = buildNeedsYouRows({ ...facts, gaps, trips: [], leads: [], requests: [] }, options).filter(
    (r) => r.tripId === tripId
  );
  return { gaps, rows, waiting: waitingOnOwners(gaps, options), policy };
}

describe("what staff see while an owner decides (7.10)", () => {
  it("reads the ask: no Needs you row while the clock runs, a count, and Owner · left on Trips", async () => {
    const t0 = daytime();
    const owner = await askingOwner();
    const req = await websiteRequest(owner.boat.boatId, t0);
    const later = new Date(t0.getTime() + HOUR);

    const view = await staffView(req.tripId, later);
    expect(view.gaps).toHaveLength(1);
    expect(view.gaps[0]).toMatchObject({ declinedAt: null, dateTakenAt: null });
    expect(view.gaps[0].dueAt).not.toBeNull();
    expect(view.rows).toEqual([]);
    expect(view.waiting).toBe(1);

    const extras = (await loadTripNextExtras(db, [req.tripId])).get(req.tripId)!;
    expect(extras.boats[0]).toMatchObject({ askedAt: expect.any(Date) });
    const facts: TripNextFacts = {
      kind: "trip",
      stage: "REQUESTED",
      bookedVia: extras.bookedVia,
      createdAt: extras.createdAt,
      guestName: "Guest",
      timezone: "America/New_York",
      totalCents: 100_000,
      balanceCents: 100_000,
      refundDueCents: 0,
      clearingCents: 0,
      dueDate: null,
      holdExpiresAt: null,
      flags: [],
      boats: extras.boats.map((b) => ({ ...b, ownerPayMissing: false })),
      decisionOwner: null,
    };
    const options = { now: later, notConfirmedAlertHours: view.policy.notConfirmedAlertHours, balanceReminderDays: 3, seesOwnerPay: true };
    expect(nextFor(facts, options)).toMatchObject({ kind: "wait", party: "owner" });
    expect(awaitsOwnerOk(facts, options)).toBe(true);
  });

  it("turns no answer by the deadline into a Now row with Answer for", async () => {
    const t0 = daytime();
    const owner = await askingOwner();
    const req = await websiteRequest(owner.boat.boatId, t0);
    const [tb] = await tripBoatsOf(req.tripId);
    const late = new Date(tb.ownerAnswerDueAt!.getTime() + 10 * 60_000);

    const view = await staffView(req.tripId, late);
    expect(view.rows).toHaveLength(1);
    expect(view.rows[0]).toMatchObject({
      type: "OWNER_NO_ANSWER",
      action: { do: "answer-for-owner", tripBoatId: req.tripBoatId },
    });
    expect(view.rows[0].title).toMatch(/didn't answer$/);
    expect(view.waiting).toBe(1);
  });

  it("turns a no into Offer another boat, and the trip no longer waits on the owner", async () => {
    const t0 = daytime();
    const owner = await askingOwner();
    const req = await websiteRequest(owner.boat.boatId, t0);
    const now = new Date(t0.getTime() + HOUR);
    await runUseCase(
      answerByLink,
      { token: await tokenOf(req.tripBoatId), answer: "NO", reason: "PRICE" },
      LINK,
      { now }
    );

    const view = await staffView(req.tripId, now);
    expect(view.gaps[0]).toMatchObject({ declineReason: "PRICE", declinedAt: expect.any(Date) });
    expect(view.rows[0]).toMatchObject({
      type: "OWNER_DECLINED",
      detail: expect.stringContaining("Not at this price"),
      action: { do: "open", label: "Offer another boat", href: `/admin/trips/${req.tripId}?offer=${req.tripBoatId}` },
    });
    expect(view.waiting).toBe(0);
  });

  it("reads a late yes that found the date taken on Needs you and the trip page", async () => {
    const staff = await makeStaff();
    const t0 = daytime();
    const owner = await askingOwner();
    const req = await websiteRequest(owner.boat.boatId, t0);
    const afterHold = new Date(t0.getTime() + 27 * HOUR);
    await runUseCase(sweepExpiredHolds, {}, systemActor("test"), { now: afterHold });
    await makeQuotedTrip(staff.actor, owner.boat.boatId, { window: req.window, now: afterHold });
    const tooLate = await runUseCase(
      answerByLink,
      { token: await tokenOf(req.tripBoatId), answer: "YES" },
      LINK,
      { now: afterHold }
    );
    expect(tooLate).toEqual({ outcome: "DATE_TAKEN" });

    const [taken] = await db
      .select({ at: events.createdAt })
      .from(events)
      .where(eq(events.tripBoatId, req.tripBoatId));
    expect(taken).toBeDefined();
    const view = await staffView(req.tripId, new Date(afterHold.getTime() + 60_000));
    expect(view.gaps[0].dateTakenAt).toBeInstanceOf(Date);
    expect(view.rows[0]).toMatchObject({ type: "OWNER_DATE_TAKEN", action: { label: "Offer another boat" } });
    const extras = await getTripPageExtras(db, req.tripId, null);
    expect(extras.boats.get(req.tripBoatId)).toMatchObject({ dateTakenAt: expect.any(Date) });
  });
});

describe("Agreed to texts on the owner face (7.3, 9.7)", () => {
  it("ticks it with today's date, keeps the first date, unticks it, and logs each change", async () => {
    const staff = await makeStaff();
    const owner = await askingOwner();
    const first = new Date("2026-10-02T15:00:00Z");

    expect(
      await runUseCase(setOwnerTextsAgreed, { ownerAccountId: owner.ownerAccountId, agreed: true }, staff.actor, {
        now: first,
      })
    ).toEqual({ changed: true });
    expect(
      await runUseCase(setOwnerTextsAgreed, { ownerAccountId: owner.ownerAccountId, agreed: true }, staff.actor)
    ).toEqual({ changed: false });
    const [ticked] = await db.select().from(ownerAccounts).where(eq(ownerAccounts.id, owner.ownerAccountId));
    expect(ticked.smsConsentAt?.toISOString()).toBe(first.toISOString());

    expect(
      await runUseCase(setOwnerTextsAgreed, { ownerAccountId: owner.ownerAccountId, agreed: false }, staff.actor)
    ).toEqual({ changed: true });
    const [unticked] = await db.select().from(ownerAccounts).where(eq(ownerAccounts.id, owner.ownerAccountId));
    expect(unticked.smsConsentAt).toBeNull();

    const logged = await db
      .select({ type: events.type, summary: events.summary })
      .from(events)
      .where(eq(events.ownerAccountId, owner.ownerAccountId));
    expect(logged.filter((e) => e.type === EVENT_TYPES.CONSENT_CHANGED).map((e) => e.summary)).toEqual(
      expect.arrayContaining(["Agreed to texts, ticked after a call", "Agreed to texts unticked"])
    );
  });

  it("is refused to staff who can't edit owners", async () => {
    const owner = await askingOwner();
    const broker = { kind: "STAFF" as const, userId: (await makeStaff()).userId, roles: ["broker" as const] };
    await expect(
      runUseCase(setOwnerTextsAgreed, { ownerAccountId: owner.ownerAccountId, agreed: true }, broker)
    ).rejects.toThrow();
  });
});
