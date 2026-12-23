import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { marketingCampaigns, tripFigures } from "@/database/schema";
import { CHANGED_SINCE, reviewOf } from "@/features/marketing/domain/campaign-review";
import {
  broadcastsSentSince,
  campaignSender,
  countSentWithOffer,
  getCampaign,
  listCampaigns,
  offerAsEmailed,
} from "@/features/marketing/queries/campaigns.reads";
import { peopleOnList } from "@/features/marketing/queries/contacts.reads";
import {
  claimCampaignSend,
  createCampaign,
  deleteCampaignDraft,
  duplicateCampaign,
  planCampaign,
  recordCampaignBroadcast,
  recordCampaignResults,
  releaseCampaignSend,
  saveCampaignDraft,
  unscheduleCampaign,
} from "@/features/marketing/use-cases";
import type { OfferFields } from "@/features/offers/offer.types";
import { bookedWithCodes } from "@/features/offers/queries/offer-results.reads";
import { getOfferSummary } from "@/features/offers/queries/offers.reads";
import { changeOffer, createOffer, deleteOffer, turnOffer } from "@/features/offers/use-cases";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { sendQuote } from "@/features/trips/use-cases/send-quote";
import { addDays, teamToday } from "@/shared/domain/local-time";
import { systemActor, type StaffActor } from "@/shared/lib/auth/actor";
import { ConflictError, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { makeBoat, makeClient, makeStaff, tripRow, tripWindow, unique } from "./setup";

/**
 * Campaigns with an offer, a planned day and results, against a real database (nothing reaches
 * Resend: the use cases are given made-up broadcast ids):
 * - A send and a change to its offer wait for each other, so no email goes out with a code that was
 *   just turned off or changed.
 * - An offer people were emailed keeps its terms, can't stop before a scheduled campaign goes out,
 *   and can't be deleted while any campaign has it.
 * - Resend's counts land on the campaign they're for, and never go back to none.
 * What a campaign without an offer does is test/db/marketing-campaigns.test.ts.
 */

const DAY_MS = 86_400_000;
const today = () => teamToday(new Date());
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);

const offerFields = (over: Partial<OfferFields> = {}): OfferFields => ({
  name: "Test offer",
  code: unique("C").replace(/-/g, "").toUpperCase().slice(-20),
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
  openTo: "ANYONE",
  startsOn: today(),
  bookBy: null,
  maxUses: null,
  showOnSite: false,
  pickedCustomerIds: [],
  ...over,
});

async function makeOffer(staff: StaffActor, over: Partial<OfferFields> = {}) {
  const fields = offerFields(over);
  const { offerId } = await runUseCase(createOffer, fields, staff);
  return { offerId, code: fields.code, fields };
}

/** A holiday draft with this offer. */
async function draftWith(staff: StaffActor, offerId: string | null): Promise<string> {
  const input = { starter: "HOLIDAY", offerId, plannedFor: null } as const;
  return (await runUseCase(createCampaign, input, staff)).campaignId;
}

/** What a page that reads it now would show. */
const reviewNow = async (campaignId: string) =>
  reviewOf((await getCampaign(db, campaignId))!, new Date());

async function claim(staff: StaffActor, campaignId: string, scheduledAt: Date | null = null) {
  const reviewed = await reviewNow(campaignId);
  const input = { campaignId, reviewed, recipientCount: 1, scheduledAt };
  return runUseCase(claimCampaignSend, input, staff);
}

/** Sends it, as Resend answering with this broadcast would. */
async function send(staff: StaffActor, campaignId: string, scheduledAt: Date | null = null) {
  const resendBroadcastId = unique("b");
  await claim(staff, campaignId, scheduledAt);
  await runUseCase(recordCampaignBroadcast, { campaignId, resendBroadcastId }, staff);
  return resendBroadcastId;
}

/**
 * Runs `first` and holds its transaction open once it calls `done`, starts `second`, checks that it
 * waits, then lets the first commit. Answers with how the second one ended.
 */
async function whileHeld(
  first: (done: () => Promise<void>) => Promise<unknown>,
  second: () => Promise<unknown>
): Promise<PromiseSettledResult<unknown>> {
  let hasLocks = () => {};
  let release = () => {};
  const locked = new Promise<void>((resolve) => (hasLocks = resolve));
  const letGo = new Promise<void>((resolve) => (release = resolve));
  const held = first(async () => {
    hasLocks();
    await letGo;
  });
  await Promise.race([locked, held]); // `held` ends first only when it failed, and throws here
  const outcome = Promise.allSettled([second()]).then(([result]) => result);
  const waited = await Promise.race([
    outcome.then(() => false),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 2_000)),
  ]);
  release();
  await held;
  expect(waited).toBe(true);
  return outcome;
}

const reasonOf = (result: PromiseSettledResult<unknown>) =>
  result.status === "rejected" ? (result.reason as Error) : null;

describe("a draft", () => {
  it("starts with its words, offer and day, and a copy takes the offer but not the day", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff, { bookBy: addDays(today(), 20) });
    const { campaignId } = await runUseCase(
      createCampaign,
      { starter: "HOLIDAY", offerId, plannedFor: addDays(today(), 3) },
      staff
    );
    expect(await getCampaign(db, campaignId)).toMatchObject({
      name: "Holiday offer",
      heading: "Happy holidays from KOS Yachts",
      offerCode: code,
      offer: { id: offerId, code, gives: "10% off the charter", status: "LIVE" },
      plannedFor: addDays(today(), 3),
      results: null,
      status: "DRAFT",
    });
    const copy = await runUseCase(duplicateCampaign, { campaignId }, staff);
    expect(await getCampaign(db, copy.campaignId)).toMatchObject({ offerId, plannedFor: null });

    await runUseCase(planCampaign, { campaignId, day: null }, staff);
    const listed = (await listCampaigns(db)).find((c) => c.id === campaignId);
    expect(listed).toMatchObject({ offerCode: code, plannedFor: null, results: null });
  });

  it("takes its offer off and on, but not one for picked guests only", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId } = await makeOffer(staff);
    const { customerId } = await makeClient(null);
    const picked = await makeOffer(staff, { openTo: "PICKED", pickedCustomerIds: [customerId] });
    const campaignId = await draftWith(staff, null);
    const save = async (id: string | null) => {
      const fields = { ...(await reviewNow(campaignId)).fields, offerId: id };
      await runUseCase(saveCampaignDraft, { campaignId, fields }, staff);
      return (await getCampaign(db, campaignId))!.offerId;
    };
    expect(await save(offerId)).toBe(offerId);
    await expect(save(picked.offerId)).rejects.toMatchObject({
      fieldErrors: { offerId: [expect.any(String)] },
    });
    expect(await save(null)).toBeNull();
  });

  it("is planned only while it's a draft", async () => {
    const { actor: staff } = await makeStaff();
    const campaignId = await draftWith(staff, null);
    await send(staff, campaignId);
    await expect(
      runUseCase(planCampaign, { campaignId, day: today() }, staff)
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("a send and a change to its offer", () => {
  it("refuses a campaign saved, or an offer changed, since the sender's page was read", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, fields } = await makeOffer(staff);
    const campaignId = await draftWith(staff, offerId);
    const press = (reviewed: Awaited<ReturnType<typeof reviewNow>>) =>
      runUseCase(
        claimCampaignSend,
        { campaignId, reviewed, recipientCount: 1, scheduledAt: null },
        staff
      );

    const first = await reviewNow(campaignId);
    const saved = { ...first.fields, subject: "New words" };
    await runUseCase(saveCampaignDraft, { campaignId, fields: saved }, staff);
    await expect(press(first)).rejects.toThrow(CHANGED_SINCE);

    const second = await reviewNow(campaignId);
    await runUseCase(changeOffer, { offerId, fields: { ...fields, percentBps: 500 } }, staff);
    await expect(press(second)).rejects.toThrow(CHANGED_SINCE);
    expect((await getCampaign(db, campaignId))?.status).toBe("DRAFT");

    expect((await press(await reviewNow(campaignId))).subject).toBe("New words");
  });

  it("waits for an offer being turned off, then refuses and is a draft again", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, code } = await makeOffer(staff);
    const campaignId = await draftWith(staff, offerId);
    const result = await whileHeld(
      (done) =>
        runUseCase(
          async (ctx, input: { offerId: string; on: boolean }) => {
            await turnOffer(ctx, input);
            await done();
          },
          { offerId, on: false },
          staff
        ),
      () => claim(staff, campaignId)
    );
    expect(reasonOf(result)).toBeInstanceOf(UserFacingError);
    expect(reasonOf(result)?.message).toMatch(new RegExp(`^${code} is deactivated`));
    expect((await getCampaign(db, campaignId))?.status).toBe("DRAFT");
  });

  it("holds the offer, so turning it off meanwhile waits, then is refused", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId } = await makeOffer(staff);
    const campaignId = await draftWith(staff, offerId);
    const reviewed = await reviewNow(campaignId);
    const result = await whileHeld(
      (done) =>
        runUseCase(
          async (ctx, input: { campaignId: string }) => {
            await claimCampaignSend(ctx, {
              ...input,
              reviewed,
              recipientCount: 1,
              scheduledAt: inDays(2),
            });
            await done();
          },
          { campaignId },
          staff
        ),
      () => runUseCase(turnOffer, { offerId, on: false }, staff)
    );
    expect(reasonOf(result)).toBeInstanceOf(ConflictError);
    expect(reasonOf(result)?.message).toMatch(
      /^“Holiday offer” is scheduled for .* Cancel it first\.$/
    );
    // Resend refused the broadcast after all: nothing holds the offer any more.
    await runUseCase(releaseCampaignSend, { campaignId }, staff);
    await runUseCase(turnOffer, { offerId, on: false }, staff);
    expect((await getOfferSummary(db, offerId, new Date()))?.status).toBe("TURNED_OFF");
  });

  it("refuses a schedule for after the offer ends", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId } = await makeOffer(staff, { bookBy: addDays(today(), 2) });
    const campaignId = await draftWith(staff, offerId);
    await expect(claim(staff, campaignId, inDays(4))).rejects.toThrow(/before the email is sent/);
    expect((await getCampaign(db, campaignId))?.status).toBe("DRAFT");
    expect((await claim(staff, campaignId, inDays(1))).status).toBe("SCHEDULED");
    await runUseCase(releaseCampaignSend, { campaignId }, staff);
  });
});

describe("an offer that's in a campaign", () => {
  it("can't stop before a scheduled one goes out, or change what it gives", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, fields } = await makeOffer(staff, { bookBy: addDays(today(), 20) });
    const campaignId = await draftWith(staff, offerId);
    const change = (over: Partial<OfferFields>) =>
      runUseCase(changeOffer, { offerId, fields: { ...fields, ...over } }, staff);
    expect((await getOfferSummary(db, offerId, new Date()))?.locked).toBe(false);

    const broadcast = await send(staff, campaignId, inDays(5));
    expect((await getOfferSummary(db, offerId, new Date()))?.locked).toBe(true);
    const goesOut = { fieldErrors: { bookBy: [expect.stringMatching(/Cancel it first\.$/)] } };
    await expect(change({ bookBy: addDays(today(), 3) })).rejects.toMatchObject(goesOut);
    await expect(change({ percentBps: 500 })).rejects.toThrow(/Cancel it first/);
    // Later or none is refused too: the email already says the day.
    await expect(change({ bookBy: addDays(today(), 30) })).rejects.toMatchObject(goesOut);
    await expect(change({ bookBy: null })).rejects.toMatchObject(goesOut);
    await change({ name: "Another name" });

    // Cancelled: it's an offer on a draft again.
    await runUseCase(unscheduleCampaign, { campaignId, resendBroadcastId: broadcast }, staff);
    await change({ bookBy: addDays(today(), 3), percentBps: 500 });
  });

  it("is shown on a sent one with the last day its email had, whatever it is now", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, fields } = await makeOffer(staff, { bookBy: addDays(today(), 5) });
    const move = (bookBy: string | null) =>
      runUseCase(changeOffer, { offerId, fields: { ...fields, bookBy } }, staff);
    await move(addDays(today(), 6)); // before the send: what the email says
    const campaignId = await draftWith(staff, offerId);
    await send(staff, campaignId);
    const asEmailed = async () => {
      const offer = (await getCampaign(db, campaignId))!.offer!;
      const { at } = (await campaignSender(db, campaignId))!;
      return (await offerAsEmailed(db, offer, at)).endsAt;
    };
    const emailed = (await getCampaign(db, campaignId))!.offer!.endsAt;
    expect(await asEmailed()).toEqual(emailed);
    await move(addDays(today(), 12));
    await move(null);
    expect((await getCampaign(db, campaignId))!.offer!.endsAt).toBeNull();
    expect(await asEmailed()).toEqual(emailed);
  });

  it("isn't held by a schedule Resend never confirmed", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId } = await makeOffer(staff);
    const campaignId = await draftWith(staff, offerId);
    await claim(staff, campaignId, inDays(5));
    const off = () => runUseCase(turnOffer, { offerId, on: false }, staff);
    await expect(off()).rejects.toThrow(/Cancel it first/); // Resend may still be answering
    await db
      .update(marketingCampaigns)
      .set({ updatedAt: new Date(Date.now() - 11 * 60_000) })
      .where(eq(marketingCampaigns.id, campaignId));
    await off();
    expect((await getOfferSummary(db, offerId, new Date()))?.status).toBe("TURNED_OFF");
    await runUseCase(releaseCampaignSend, { campaignId }, staff);
  });

  it("keeps what it gives once it went out, and can still be turned off", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId, fields } = await makeOffer(staff);
    await send(staff, await draftWith(staff, offerId));
    await send(staff, await draftWith(staff, offerId));
    expect(await countSentWithOffer(db, offerId)).toBe(2);
    await expect(
      runUseCase(changeOffer, { offerId, fields: { ...fields, percentBps: 500 } }, staff)
    ).rejects.toThrow(/has been emailed to customers/);
    await runUseCase(turnOffer, { offerId, on: false }, staff);
  });

  it("can't be deleted while even a draft has it", async () => {
    const { actor: staff } = await makeStaff();
    const { offerId } = await makeOffer(staff);
    const campaignId = await draftWith(staff, offerId);
    const remove = () => runUseCase(deleteOffer, { offerId }, staff);
    await expect(remove()).rejects.toThrow(/is in the campaign “Holiday offer”/);
    await runUseCase(deleteCampaignDraft, { campaignId }, staff);
    await remove();
    expect(await getOfferSummary(db, offerId, new Date())).toBeNull();
  });
});

describe("results", () => {
  const job = systemActor("campaign-results");
  const counts = {
    delivered: 97,
    opened: 40,
    clicked: 12,
    bounced: 3,
    complained: 0,
    unsubscribed: 1,
  };

  it("land on the campaign with that broadcast, leaving everything else as it is", async () => {
    const { actor: staff } = await makeStaff();
    const campaignId = await draftWith(staff, null);
    const resendBroadcastId = await send(staff, campaignId);
    const before = (await getCampaign(db, campaignId))!;
    const record = (id: string) =>
      runUseCase(recordCampaignResults, { campaignId, resendBroadcastId: id, counts }, job);

    expect(await record("b_other")).toEqual({ changed: false });
    expect((await getCampaign(db, campaignId))?.results).toBeNull();
    expect(await record(resendBroadcastId)).toEqual({ changed: true });
    expect(await getCampaign(db, campaignId)).toEqual({
      ...before,
      results: { ...counts, at: expect.any(Date) },
    });
    const listed = (await listCampaigns(db)).find((c) => c.id === campaignId);
    expect(listed?.results).toMatchObject(counts);
  });

  it("are asked for from when each one went out, for the ones sent since then", async () => {
    const { actor: staff } = await makeStaff();
    const sent = await draftWith(staff, null);
    const broadcast = await send(staff, sent);
    const scheduled = await draftWith(staff, null);
    const later = await send(staff, scheduled, inDays(2));
    // One that was scheduled, and that Resend finished sending an hour after its time.
    const slow = await draftWith(staff, null);
    const slowBroadcast = await send(staff, slow, inDays(1));
    const [startedAt, finishedAt] = [inDays(-2), new Date(Date.now() - 2 * DAY_MS + 3_600_000)];
    await db
      .update(marketingCampaigns)
      .set({ status: "SENT", scheduledAt: startedAt, sentAt: finishedAt })
      .where(eq(marketingCampaigns.id, slow));

    const asked = await broadcastsSentSince(db, inDays(-30));
    const byId = new Map(asked.map((b) => [b.id, b]));
    expect(byId.get(sent)?.resendBroadcastId).toBe(broadcast);
    expect(byId.get(slow)).toEqual({
      id: slow,
      resendBroadcastId: slowBroadcast,
      since: startedAt,
    });
    expect(byId.has(scheduled)).toBe(false);
    expect((await broadcastsSentSince(db, inDays(-1))).map((b) => b.id)).not.toContain(slow);

    // Tidy: nothing is left scheduled.
    await runUseCase(
      unscheduleCampaign,
      { campaignId: scheduled, resendBroadcastId: later },
      staff
    );
  });
});

describe("the Overview's counts", () => {
  it("counts a trip booked with a code, and what it comes to", async () => {
    const { actor: staff } = await makeStaff();
    const { code } = await makeOffer(staff);
    const { customerId } = await makeClient(null);
    const { boatId } = await makeBoat();
    const since = new Date(Date.now() - 60_000);
    const before = await bookedWithCodes(db, since);
    const { tripId } = await runUseCase(
      createTrip,
      {
        customer: { customerId },
        boats: [{ boatId, ...tripWindow(30), guestCount: 4 }],
        source: "PHONE",
        price: { addOns: [], offerCode: code },
        acknowledgeWarnings: true,
      },
      staff
    );
    // A request isn't a booking.
    expect(await bookedWithCodes(db, since)).toEqual(before);

    await runUseCase(
      sendQuote,
      { tripId, email: false, sms: false, ownerOk: { via: "PHONE" }, acknowledgeWarnings: true },
      staff
    );
    await runUseCase(
      recordManualPayment,
      {
        tripId,
        amountCents: 93_591, // the $1,000 charter less 10%, and the 3.99% fee
        method: "ZELLE",
        receivedAt: new Date(),
        reference: unique("zelle"),
        idempotencyKey: unique("pay"),
      },
      staff
    );
    const bookedAt = (await tripRow(tripId))!.bookedAt!;
    const [figures] = await db.select().from(tripFigures).where(eq(tripFigures.tripId, tripId));
    const booked = await bookedWithCodes(db, since);
    expect(booked).toEqual({
      trips: before.trips + 1,
      bookedCents: before.bookedCents + figures.grossCents,
    });
    const later = await bookedWithCodes(db, new Date(bookedAt.getTime() + 1));
    expect(later.trips).toBeLessThan(booked.trips);
  });

  it("counts everyone on the list, and who joined since", async () => {
    const since = new Date(Date.now() - 60_000);
    const before = await peopleOnList(db, since);
    await makeClient(null);
    expect(await peopleOnList(db, since)).toEqual({
      people: before.people + 1,
      joined: before.joined + 1,
    });
    // Far off: other files' guests are made on clocks set a day or more ahead.
    expect((await peopleOnList(db, inDays(3650))).joined).toBe(0);
  });
});
