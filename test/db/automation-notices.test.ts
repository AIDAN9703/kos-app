/**
 * Wave 5's automation and notices against a real database: a no escalated
 * to every admin after 4 working hours (PORTALS 7.7.6), a late job in the
 * bell (10.1 row 42), a replaced captain told (wave 2's leftover), quiet
 * leads closed by the daily job and a marketplace lead given to whoever last
 * worked the guest (10.1 rows 2 and 5), holds that read "Owner asked", and
 * the owner's Needs attention problems. Mail goes to the outbox; texts never
 * leave (ALLOW_REAL_SMS is never set).
 */
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/database/client";
import {
  boatExternalCalendars,
  boatRates,
  captainProfiles,
  events,
  inboundEmails,
  inquiries,
  jobRuns,
  ownerAccounts,
  tripBoats,
  users,
} from "@/database/schema";
import { closeStaleLeads } from "@/features/inquiries/use-cases/close-stale-leads";
import { recordMarketplaceLead } from "@/features/inquiries/use-cases/record-marketplace-lead";
import { submitInquiry } from "@/features/inquiries/use-cases/submit-inquiry";
import { ownerDeclineEscalations } from "@/features/jobs/jobs/owner-declines";
import { ownerBoatProblems } from "@/features/owner-dashboard/queries/owner-attention.reads";
import { jobHealth } from "@/features/reports/queries/needs-you.reads";
import { ownerAnswerUrl, ownerLinkSeed } from "@/features/trips/owner-link";
import { listCalendar } from "@/features/trips/queries/trip-views.reads";
import { answerByLink, askOwnerAgain } from "@/features/trips/use-cases/answer-owner";
import { assignCaptain } from "@/features/trips/use-cases/assign-captain";
import { requestToBook } from "@/features/trips/use-cases/request-to-book";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { addDays, localDate } from "@/shared/domain/local-time";
import { cronActor, systemActor } from "@/shared/lib/auth/actor";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeGuest,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  outside,
  TOTAL_CENTS,
  tripBoatsOf,
  tripRow,
  tripWindow,
  unique,
  TICKED,
} from "./setup";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LINK = systemActor("owner-link");

beforeAll(() => {
  delete process.env.ALLOW_REAL_SMS;
});

/** 4 PM UTC today: noon in Miami, inside working and texting hours. */
function daytime(): Date {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 16, 0, 0));
}

/** An owner who asks, with a contact email and no texts. */
async function askingOwner() {
  const name = unique("bayview");
  const [row] = await inTransaction((tx) =>
    tx
      .insert(ownerAccounts)
      .values({
        name: `Bayview ${name}`,
        payoutMethod: "ZELLE",
        zelleContact: "owner@owners.test",
        contactEmail: `${name}@owners.test`,
      })
      .returning({ id: ownerAccounts.id })
  );
  const boat = await makeBoat({ ownerAccountId: row.id });
  return { ownerAccountId: row.id, boat };
}

/** A website request on the boat, made at `now`: the owner is asked and the date held. */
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
  return { ...made, tripBoatId: tb.id, window };
}

async function tokenOf(tripBoatId: string): Promise<string> {
  const [tb] = await db.select().from(tripBoats).where(eq(tripBoats.id, tripBoatId));
  const seed = ownerLinkSeed(tb);
  if (!seed) throw new Error("No ask went out");
  return ownerAnswerUrl(seed).split("/o/")[1];
}

describe("a no nobody acted on (PORTALS 7.7.6)", () => {
  it("goes to every admin after 4 working hours, once, and not before", async () => {
    const admin = await makeStaff();
    const owner = await askingOwner();
    const t0 = daytime();
    const req = await websiteRequest(owner.boat.boatId, t0);
    const declinedAt = new Date(t0.getTime() + HOUR);
    await runUseCase(
      answerByLink,
      { token: await tokenOf(req.tripBoatId), answer: "NO", reason: "OWNER_USE" },
      LINK,
      { now: declinedAt }
    );
    const key = `team:owner_declined_escalated:${req.tripBoatId}:${declinedAt.toISOString()}`;

    // An hour on: within the 4 working hours.
    await ownerDeclineEscalations(new Date(declinedAt.getTime() + HOUR));
    expect(await messagesKeyed(key)).toEqual([]);

    // Later that day, past them: every admin, the fixture's among them.
    const later = new Date(declinedAt.getTime() + 6 * HOUR);
    const first = await ownerDeclineEscalations(later);
    expect(first.ok).toBe(true);
    const rows = await messagesKeyed(key);
    expect(rows.find((r) => r.toAddress === admin.email)).toMatchObject({
      template: "team.alert",
      tripId: req.tripId,
      dedupeKey: `${key}:to:${admin.email}`,
      subject: expect.stringMatching(/^Still open: Bayview .* can't do KOS-\d+ · /),
    });

    // The next tick sends nothing again.
    const again = await ownerDeclineEscalations(new Date(later.getTime() + 15 * 60_000));
    expect(again.counts.sent ?? 0).toBe(0);
    expect(await messagesKeyed(key)).toHaveLength(rows.length);
    expect(outside.texts).toEqual([]);
  });

  it("isn't sent once staff acted on it: they asked the owner again", async () => {
    const staff = await makeStaff();
    const owner = await askingOwner();
    const t0 = daytime();
    const req = await websiteRequest(owner.boat.boatId, t0);
    const declinedAt = new Date(t0.getTime() + HOUR);
    await runUseCase(
      answerByLink,
      { token: await tokenOf(req.tripBoatId), answer: "NO", reason: "PRICE" },
      LINK,
      { now: declinedAt }
    );
    await runUseCase(askOwnerAgain, { tripBoatId: req.tripBoatId }, staff.actor, {
      now: new Date(declinedAt.getTime() + HOUR),
    });
    const [tb] = await tripBoatsOf(req.tripId);
    expect(tb.ownerDeclinedAt).toBeNull();
    await ownerDeclineEscalations(new Date(declinedAt.getTime() + 6 * HOUR));
    expect(await messagesKeyed(`team:owner_declined_escalated:${req.tripBoatId}:`)).toEqual([]);
  });
});

describe("late jobs (PORTALS 10.1 row 42)", () => {
  it("flags a job with no run in twice its interval, only where the schedule runs the jobs", async () => {
    const now = new Date();
    const startedAt = new Date(now.getTime() - 60_000);
    await inTransaction((tx) =>
      tx.insert(jobRuns).values({
        job: "marketing-sync",
        startedAt,
        finishedAt: now,
        ok: true,
        result: { steps: { "marketing-sync": { ok: true, counts: {} } } },
      })
    );
    const at = (ms: number) => new Date(now.getTime() + ms);
    expect((await jobHealth(db, at(30 * 60_000), true)).late.find((j) => j.job === "marketing-sync")).toBeUndefined();
    expect((await jobHealth(db, at(3 * HOUR), true)).late.find((j) => j.job === "marketing-sync")).toEqual({
      job: "marketing-sync",
      lastStartedAt: startedAt,
      lateAt: new Date(startedAt.getTime() + 2 * HOUR),
    });
    expect((await jobHealth(db, at(3 * HOUR), false)).late).toEqual([]);
  });
});

describe("a captain replaced in the picker (wave 2's leftover)", () => {
  async function makeCaptain() {
    const name = unique("captain");
    const email = `${name}@kos.test`;
    const userId = await inTransaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({ email, name: `Captain ${name}`, role: "captain", emailVerified: true })
        .returning({ id: users.id });
      await tx.insert(captainProfiles).values({
        userId: user.id,
        status: "ACTIVE",
        uscgLicensed: true,
        licenseExpiry: new Date(Date.now() + 2 * 365 * DAY),
        defaultTripCostCents: 25_000,
      });
      return user.id;
    });
    return { userId, email };
  }

  it("tells the captain taken off, when replaced and when removed", async () => {
    const staff = await makeStaff();
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    const trip = await makeQuotedTrip(staff.actor, boat.boatId);
    const dan = await makeCaptain();
    const amy = await makeCaptain();

    await runUseCase(assignCaptain, { tripBoatId: trip.tripBoatId, captainUserId: dan.userId }, staff.actor);
    expect(await messagesKeyed(`captain_off:${trip.tripBoatId}:`)).toEqual([]);

    await runUseCase(assignCaptain, { tripBoatId: trip.tripBoatId, captainUserId: amy.userId }, staff.actor);
    const danOff = await messagesKeyed(`captain_off:${trip.tripBoatId}:${dan.userId}:`);
    expect(danOff).toEqual([
      expect.objectContaining({ template: "captain.trip_cancelled", toAddress: dan.email, tripId: trip.tripId }),
    ]);
    expect((danOff[0].data as { payload: { why: string } }).payload.why).toBe("TAKEN_OFF");

    // The same captain again (a new cost) tells nobody; removing her tells her.
    await runUseCase(
      assignCaptain,
      { tripBoatId: trip.tripBoatId, captainUserId: amy.userId, costCents: 30_000 },
      staff.actor
    );
    expect(await messagesKeyed(`captain_off:${trip.tripBoatId}:${amy.userId}:`)).toEqual([]);
    await runUseCase(assignCaptain, { tripBoatId: trip.tripBoatId, captainUserId: null }, staff.actor);
    expect(await messagesKeyed(`captain_off:${trip.tripBoatId}:${amy.userId}:`)).toEqual([
      expect.objectContaining({ template: "captain.trip_cancelled", toAddress: amy.email }),
    ]);
    expect(outside.texts).toEqual([]);
  });
});

describe("leads (PORTALS 10.1 rows 2 and 5)", () => {
  async function lead(
    staff: Awaited<ReturnType<typeof makeStaff>>,
    o: { preferredDate?: string; dateFlexible?: boolean } = {}
  ) {
    const made = await runUseCase(
      submitInquiry,
      {
        contact: { name: "Quiet Guest", email: `${unique("lead")}@guests.test`, source: "staff" },
        source: "PHONE",
        preferredDate: o.preferredDate ?? null,
        dateFlexible: o.dateFlexible,
      },
      staff.actor
    );
    return made.inquiryId;
  }
  const leadRow = async (id: string) => (await db.select().from(inquiries).where(eq(inquiries.id, id)))[0];

  it("closes a lead quiet for 21 days or whose date passed, as no answer, on its timeline", async () => {
    const staff = await makeStaff();
    const now = new Date();
    const dateSoon = addDays(localDate(now, "America/New_York"), 5);
    const quiet = await lead(staff);
    const worked = await lead(staff);
    const datePassed = await lead(staff, { preferredDate: dateSoon });
    const flexible = await lead(staff, { preferredDate: dateSoon, dateFlexible: true });
    // Staff noted something on one lead 20 days from now.
    await inTransaction((tx) =>
      tx.insert(events).values({
        inquiryId: worked,
        type: EVENT_TYPES.NOTE_ADDED,
        summary: "Called, they're thinking",
        actorKind: "STAFF",
        actorUserId: staff.userId,
        createdAt: new Date(now.getTime() + 20 * DAY),
      })
    );

    // A week on: only the passed fixed date closes.
    await runUseCase(closeStaleLeads, {}, cronActor("close-stale-leads"), { now: new Date(now.getTime() + 7 * DAY) });
    expect((await leadRow(datePassed)).status).toBe("CLOSED");
    expect(await leadRow(datePassed)).toMatchObject({ closeReason: "NO_ANSWER", closedByUserId: null });
    for (const id of [quiet, worked, flexible]) expect((await leadRow(id)).status).toBe("NEW");

    // 22 days on: the quiet ones close; the one worked 2 days before stays.
    await runUseCase(closeStaleLeads, {}, cronActor("close-stale-leads"), { now: new Date(now.getTime() + 22 * DAY) });
    expect((await leadRow(quiet)).status).toBe("CLOSED");
    expect((await leadRow(flexible)).status).toBe("CLOSED");
    expect((await leadRow(worked)).status).toBe("NEW");

    const [closedEvent] = await db
      .select()
      .from(events)
      .where(and(eq(events.inquiryId, quiet), eq(events.type, EVENT_TYPES.INQUIRY_CLOSED)));
    expect(closedEvent).toMatchObject({ summary: "Closed: no answer for 21 days", actorKind: "CRON" });
    const [dateEvent] = await db
      .select()
      .from(events)
      .where(and(eq(events.inquiryId, datePassed), eq(events.type, EVENT_TYPES.INQUIRY_CLOSED)));
    expect(dateEvent.summary).toBe("Closed: the guest's date passed");
  });

  it("refuses anyone but the job", async () => {
    const staff = await makeStaff();
    await expect(runUseCase(closeStaleLeads, {}, staff.actor)).rejects.toThrow(/Only the scheduled job/);
  });

  it("gives a marketplace lead to whoever last worked that guest", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boat.boatId);
    expect((await tripRow(trip.tripId))?.staffUserId).toBe(staff.userId);

    const email = async () => {
      const [row] = await inTransaction((tx) =>
        tx
          .insert(inboundEmails)
          .values({ messageId: `<${unique("msg")}@boatsetter.test>`, fromAddress: "leads@boatsetter.com", subject: "New lead" })
          .returning({ id: inboundEmails.id })
      );
      return row.id;
    };
    const parsed = (guestEmail: string | null) => ({
      source: "BOATSETTER" as const,
      name: "Returning Guest",
      email: guestEmail,
      phone: null,
      relayEmail: null,
      preferredDate: null,
      guestCount: 6,
      boatName: null,
      message: "Back again",
      threadUrl: null,
    });
    const known = await runUseCase(
      recordMarketplaceLead,
      { inboundEmailId: await email(), lead: parsed(trip.customerEmail), method: "PARSED", bodyText: "" },
      systemActor("inbound-email")
    );
    expect((await db.select().from(inquiries).where(eq(inquiries.id, known.inquiryId)))[0].staffUserId).toBe(
      staff.userId
    );
    const [assigned] = await db
      .select()
      .from(events)
      .where(and(eq(events.inquiryId, known.inquiryId), eq(events.type, EVENT_TYPES.INQUIRY_ASSIGNED)));
    expect(assigned.summary).toMatch(/who worked with this guest before$/);
    // The new-lead alert, sent after commit, goes to them.
    expect(await messagesKeyed(`team:new_inquiry:${known.inquiryId}:to:${staff.email}`)).toHaveLength(1);

    // A guest nobody has worked stays unassigned.
    const fresh = await runUseCase(
      recordMarketplaceLead,
      { inboundEmailId: await email(), lead: parsed(`${unique("new")}@guests.test`), method: "PARSED", bodyText: "" },
      systemActor("inbound-email")
    );
    expect((await db.select().from(inquiries).where(eq(inquiries.id, fresh.inquiryId)))[0].staffUserId).toBeNull();
  });
});

describe("holds that read Owner asked (PORTALS 7.5)", () => {
  it("marks a Requested trip's hold while its owner is asked", async () => {
    const owner = await askingOwner();
    const req = await websiteRequest(owner.boat.boatId, new Date());
    const range = { from: new Date(req.window.startsAt.getTime() - DAY), to: new Date(req.window.endsAt.getTime() + DAY) };
    const items = await listCalendar(db, range, { boatIds: [owner.boat.boatId] });
    expect(items).toEqual([
      expect.objectContaining({ kind: "HOLD", id: req.tripBoatId, stage: "REQUESTED", ownerAsked: true }),
    ]);
  });
});

describe("Needs attention's boat problems (PORTALS 4.1)", () => {
  it("lists live rates with no net and calendars whose last sync failed", async () => {
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    await inTransaction(async (tx) => {
      await tx.insert(boatRates).values([
        { boatId: boat.boatId, unit: "DAY", quantity: 1, guestPriceCents: 300_000, ownerNetCents: null },
        { boatId: boat.boatId, unit: "HOUR", quantity: 8, guestPriceCents: 180_000, ownerNetCents: null, isActive: false },
      ]);
      await tx.insert(boatExternalCalendars).values([
        { boatId: boat.boatId, name: "Google", icalUrl: "https://calendar.test/a.ics", lastSyncStatus: "ERROR" },
        { boatId: boat.boatId, name: "Boatsetter", icalUrl: "https://calendar.test/b.ics", lastSyncStatus: "SUCCESS" },
        {
          boatId: boat.boatId,
          name: "Paused",
          icalUrl: "https://calendar.test/c.ics",
          lastSyncStatus: "ERROR",
          syncEnabled: false,
        },
      ]);
    });
    expect(await ownerBoatProblems(db, ownerAccountId)).toEqual([
      { boatId: boat.boatId, ratesWithoutNet: [{ unit: "DAY", quantity: 1 }], brokenCalendars: ["Google"] },
    ]);
    // The fixture's 4-hour rate has its net: an owner with nothing wrong gets nothing.
    const other = await makeOwner();
    await makeBoat({ ownerAccountId: other.ownerAccountId });
    expect(await ownerBoatProblems(db, other.ownerAccountId)).toEqual([]);
  });
});
