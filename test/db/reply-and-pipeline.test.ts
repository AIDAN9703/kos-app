import { asc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { events, inquiries } from "@/database/schema";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { listInquiriesAwaitingReply, listInquiriesByIds } from "@/features/inquiries/queries/inquiries.reads";
import { replyToLead, submitInquiry } from "@/features/inquiries/use-cases";
import { nextFor } from "@/features/pipeline/domain/next-move";
import { tripNextFacts } from "@/features/pipeline/pipeline-rows";
import { listPipelineItems, loadTripNextExtras } from "@/features/pipeline/queries/pipeline.reads";
import { replyToTripGuest } from "@/features/pipeline/use-cases";
import { attentionFlagsFor } from "@/features/trips/board.searchParams";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { getBoardRows } from "@/features/trips/queries/trip-views.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { systemActor } from "@/shared/lib/auth/actor";
import { InvalidFields } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { tripMoney } from "@/shared/money";
import {
  eventsOf,
  makeBoat,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  outside,
  tripWindow,
  unique,
} from "./setup";

const HOUR_MS = 3_600_000;

/** A website lead from a new guest, as the public form files it: NEW and unassigned. */
async function websiteLead(tag: string): Promise<{ inquiryId: string; customerId: string; email: string }> {
  const email = `${tag}@guests.test`;
  const made = await runUseCase(
    submitInquiry,
    {
      contact: { name: `Priya ${tag}`, email, source: "inquiry" },
      channel: "WEBSITE",
      websiteForm: "CONTACT",
      message: "12 of us, a sandbar day?",
      preferredDate: localDate(new Date(Date.now() + 30 * 24 * HOUR_MS), "America/New_York"),
      guestCount: 12,
    },
    systemActor("public-form")
  );
  return { ...made, email };
}

async function inquiryEvents(inquiryId: string) {
  return db
    .select()
    .from(events)
    .where(eq(events.inquiryId, inquiryId))
    .orderBy(asc(events.createdAt));
}

/**
 * PORTALS 6.1 b and 9.2 against real rows: Reply on a lead and on a trip
 * goes through the messaging module (a message row, the email out), and the
 * lead is claimed, marked Replied and off the reply-due list. Trips' union
 * read finds the lead and the trip in their lanes, and the Next rule moves
 * the lead from Reply to Build the trip.
 */
describe("Reply and the Trips list", () => {
  it("answers a lead by email: claims it, marks it Replied, stops the reply-due alert, sends and logs", async () => {
    const staff = await makeStaff();
    const tag = unique("reply").toLowerCase();
    const lead = await websiteLead(tag);
    const createdAt = (await db.select().from(inquiries).where(eq(inquiries.id, lead.inquiryId)))[0].createdAt;
    const due = (from: Date) =>
      listInquiriesAwaitingReply(db, new Date(from.getTime() - HOUR_MS), new Date(from.getTime() + HOUR_MS));
    expect((await due(createdAt)).map((i) => i.id)).toContain(lead.inquiryId);

    // A text needs SMS consent (and a phone): refused, and nothing changes.
    await expect(
      runUseCase(replyToLead, { inquiryId: lead.inquiryId, how: "SMS", text: "Hi" }, staff.actor)
    ).rejects.toBeInstanceOf(InvalidFields);
    expect((await listInquiriesByIds(db, [lead.inquiryId], new Date()))[0]).toMatchObject({
      status: "NEW",
      staffUserId: null,
    });

    outside.emails.length = 0;
    await runUseCase(
      replyToLead,
      { inquiryId: lead.inquiryId, how: "EMAIL", text: "Hi Priya,\nThree boats are free that day." },
      staff.actor
    );

    const [row] = await listInquiriesByIds(db, [lead.inquiryId], new Date());
    expect(row).toMatchObject({ status: "REPLIED", staffUserId: staff.userId });
    expect(row.firstRepliedAt).not.toBeNull();
    // The reply-due alert reads NEW leads with no reply: this one has left it.
    expect((await due(createdAt)).map((i) => i.id)).not.toContain(lead.inquiryId);

    const logged = await inquiryEvents(lead.inquiryId);
    const replied = logged.find((e) => e.type === EVENT_TYPES.INQUIRY_REPLIED);
    expect(logged.map((e) => e.type)).toContain(EVENT_TYPES.INQUIRY_CLAIMED);
    expect(replied).toMatchObject({
      summary: "Replied by email",
      content: "Hi Priya,\nThree boats are free that day.",
      contactMethod: "EMAIL",
      actorUserId: staff.userId,
    });

    const sent = await messagesKeyed(`reply:${lead.inquiryId}:`);
    expect(sent.map((m) => [m.channel, m.template, m.status, m.toAddress, m.inquiryId, m.customerId])).toEqual([
      ["EMAIL", "guest.reply", "SENT", lead.email, lead.inquiryId, lead.customerId],
    ]);
    expect(sent[0].dedupeKey).toBe(`reply:${lead.inquiryId}:${replied!.id}`);
    // Off production a guest's email goes to the test inbox; the row keeps who it was for.
    const mail = outside.emails.filter((e) => e.subject === "Your charter with KOS Yachts");
    expect(mail).toHaveLength(1);
    expect(mail[0].text).toContain("Three boats are free that day.");
  });

  it("writes to a trip's guest from the trip, on its timeline", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(30) });
    outside.emails.length = 0;

    await runUseCase(
      replyToTripGuest,
      { tripId: trip.tripId, channel: "EMAIL", text: "Your captain is Dan." },
      staff.actor
    );
    const [contact] = await eventsOf(trip.tripId, EVENT_TYPES.CONTACT_LOGGED);
    expect(contact).toMatchObject({ summary: "Emailed the guest", content: "Your captain is Dan.", contactMethod: "EMAIL" });
    const sent = await messagesKeyed(`reply:${trip.tripId}:`);
    expect(sent.map((m) => [m.template, m.status, m.toAddress, m.tripId])).toEqual([
      ["guest.reply", "SENT", trip.customerEmail, trip.tripId],
    ]);
    expect(outside.emails.map((e) => e.subject)).toEqual([`About your trip ${formatTripRef(trip.number)} — KOS Yachts`]);

    await expect(
      runUseCase(replyToTripGuest, { tripId: trip.tripId, channel: "SMS", text: "Hi" }, staff.actor)
    ).rejects.toBeInstanceOf(InvalidFields);
  });

  it("lists a lead and a trip in their lanes, and the lead's Next moves from Reply to Build the trip", async () => {
    const staff = await makeStaff();
    const tag = unique("lane").toLowerCase();
    const lead = await websiteLead(tag);
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(30) });
    const now = new Date();
    const scope = { trips: { userId: staff.userId, viewAll: true }, leads: { userId: staff.userId, viewAll: true } };

    const leadItems = await listPipelineItems(db, { text: tag, now }, scope);
    expect(leadItems.map((i) => [i.kind, i.id, i.lane])).toEqual([["lead", lead.inquiryId, "new"]]);
    const options = { now, notConfirmedAlertHours: 48, balanceReminderDays: 3, seesOwnerPay: true };
    const next = async () => {
      const [l] = await listInquiriesByIds(db, [lead.inquiryId], now);
      return nextFor({ kind: "lead", status: l.status, firstRepliedAt: l.firstRepliedAt, createdAt: l.createdAt }, options);
    };
    expect(await next()).toMatchObject({ kind: "do", verb: "REPLY", label: "Reply" });
    await runUseCase(replyToLead, { inquiryId: lead.inquiryId, how: "CALL", text: "Called her" }, staff.actor);
    expect(await next()).toMatchObject({ kind: "do", verb: "BUILD_TRIP" });

    // The trip by its number: Quoted, a KOS fleet boat, so the guest has the ball until the hold ends.
    const tripItems = await listPipelineItems(db, { text: formatTripRef(trip.number), now }, scope);
    expect(tripItems.map((i) => [i.kind, i.id, i.lane])).toEqual([["trip", trip.tripId, "quoted"]]);
    const policy = await getPolicy(db);
    const [board] = await getBoardRows(db, [trip.tripId], now, policy);
    const facts = (await loadTripMoneyFacts(db, [trip.tripId])).get(trip.tripId)!;
    const extras = (await loadTripNextExtras(db, [trip.tripId])).get(trip.tripId)!;
    const money = tripMoney(facts, localDate(now, board.timezone));
    const tripNext = nextFor(tripNextFacts(board, money, extras, attentionFlagsFor(true)), options);
    expect(tripNext).toMatchObject({ kind: "wait", party: "guest" });
    expect(tripNext.kind === "wait" && tripNext.label).toMatch(/^Guest · hold ends /);

    // A broker sees their own and the unassigned ones: the lead is the staff member's now, so not theirs.
    const broker = { userId: (await makeStaff()).userId, viewAll: false };
    expect(await listPipelineItems(db, { text: tag, now }, { trips: broker, leads: broker })).toEqual([]);
  });
});
