import { randomInt } from "node:crypto";
import { and, eq, inArray, like } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db, type Tx } from "@/database/client";
import {
  chatConversations,
  chatMessages,
  customers,
  events,
  inquiries,
  marketingCampaigns,
  messages,
  ownerAccounts,
  users,
} from "@/database/schema";
import type { NewCustomer } from "@/features/customers/customer.types";
import { insertCustomer } from "@/features/customers/queries/customers.writes";
import { recordSmsKeyword, recordTextReport } from "@/features/customers/use-cases";
import { reviewOf } from "@/features/marketing/domain/campaign-review";
import { isSameNumber, type WhyNotTexted } from "@/features/marketing/domain/textable";
import {
  campaignsToText,
  campaignTextKey,
  campaignTextResults,
  countTextable,
  isTextOpen,
  nextToText,
  peopleToConfirm,
  textableSizes,
  textsOnKey,
} from "@/features/marketing/queries/campaign-texts.reads";
import { getCampaign } from "@/features/marketing/queries/campaigns.reads";
import { consentIsForPhoneSql, whyNotTextedSql } from "@/features/marketing/queries/textable-sql";
import {
  cancelCampaignTexts,
  claimCampaignSend,
  createCampaign,
  deleteCampaignDraft,
  finishCampaignTexts,
  recordCampaignBroadcast,
  recordFailedSend,
  unscheduleCampaign,
} from "@/features/marketing/use-cases";
import {
  abandonMessage,
  claimMessage,
  finishMessage,
  recordTextStatus,
} from "@/features/messaging/queries/messages.writes";
import { recordInboundText } from "@/features/pipeline/use-cases";
import { RULES } from "@/shared/domain/policy";
import { systemActor } from "@/shared/lib/auth/actor";
import { ConflictError } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeBroker,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  payInFull,
  tripRow,
  unique,
} from "./setup";

/**
 * Offers by text (rule 14.7) and texts from guests, on a real Postgres. No text leaves: the job
 * that sends them isn't run here, its reads and writes are.
 * - Who gets them: every reason someone doesn't, from real rows; the number a yes was for, in SQL
 *   and in TypeScript; a phone two people share counts, and is texted, once.
 * - The next to text skips a person or a number already tried, and tries a turned-away one again
 *   until the limit. A STOP takes the yes back from every record with that number.
 * - Twilio's reports come in any order: delivered stands, and a failure is never tried again.
 * - A campaign's texts can be cancelled until they're done, and keep a draft from being deleted.
 * - A guest's text lands on their trip, or their lead, once per Twilio id.
 */

const job = systemActor("campaign-texts");
const YES = new Date("2026-12-01T15:00:00Z");

/** A Miami mobile number carriers would take (the exchange can't start with 0 or 1). */
const mobile = () => `+1786${randomInt(2_000_000, 10_000_000)}`;
const digitsOf = (phone: string) => phone.slice(2);

/** Someone who said yes to offers by text for `phone`, on a list of the test's own. */
async function person(list: string, phone: string, over: Partial<NewCustomer> = {}) {
  const name = unique("texts");
  const { id } = await inTransaction((tx) =>
    insertCustomer(tx, {
      name,
      email: `${name}@guests.test`,
      phone,
      source: list,
      marketingSmsConsentAt: YES,
      marketingSmsConsentSource: "profile settings",
      marketingSmsConsentPhone: phone,
      ...over,
    })
  );
  return { id, phone, digits: digitsOf(phone) };
}

const newList = () => `import:${unique("Texts")}`;

async function draft(audience = "ALL") {
  const { actor } = await makeStaff(["marketing"]);
  const { campaignId } = await runUseCase(
    createCampaign,
    { starter: "BLANK", offerId: null, plannedFor: null },
    actor
  );
  await db
    .update(marketingCampaigns)
    .set({ subject: "Boats free in June", textBody: "Boats are open.", audience })
    .where(eq(marketingCampaigns.id, campaignId));
  return { campaignId, actor };
}

/** A campaign that went out, or is scheduled, with this many people to text. */
async function sent(
  o: { audience?: string; scheduledAt?: Date; phones?: number | null; now?: Date } = {}
) {
  const made = await draft(o.audience);
  const { campaignId, actor } = made;
  const resendBroadcastId = unique("b");
  await runUseCase(
    claimCampaignSend,
    {
      campaignId,
      reviewed: reviewOf((await getCampaign(db, campaignId))!, new Date()),
      recipientCount: 1,
      textRecipientCount: o.phones === undefined ? 2 : o.phones,
      scheduledAt: o.scheduledAt ?? null,
    },
    actor,
    { now: o.now }
  );
  await runUseCase(recordCampaignBroadcast, { campaignId, resendBroadcastId }, actor, {
    now: o.now,
  });
  return { ...made, resendBroadcastId };
}

type Person = Awaited<ReturnType<typeof person>>;

/** One try at a campaign's text to someone, as the sender claims it. Null: it isn't theirs to send. */
const claimText = (campaignId: string, to: Person) =>
  inTransaction((tx) =>
    claimMessage(tx, {
      dedupeKey: campaignTextKey(campaignId, to.digits),
      channel: "SMS",
      template: "guest.campaign_text",
      toAddress: to.phone,
      subject: null,
      data: { audience: "guest", payload: { text: "Boats are open." } },
      links: { customerId: to.id, campaignId },
    })
  );
const mark = (id: string, r: { status: "SENT" | "FAILED"; error?: string }) =>
  inTransaction((tx) => finishMessage(tx, id, { ...r, at: new Date() }));
async function texted(campaignId: string, to: Person) {
  const claim = await claimText(campaignId, to);
  await mark(claim!.id, { status: "SENT" });
  return claim!.id;
}
const messageRow = async (id: string) =>
  (await db.select().from(messages).where(eq(messages.id, id)))[0];
const customerRow = async (id: string) =>
  (await db.select().from(customers).where(eq(customers.id, id)))[0];
const next = async (campaign: { id: string; audience: string }, limit = 10) =>
  (await nextToText(db, campaign, limit)).map((p) => p.customerId);

describe("who gets offers by text", () => {
  it("says every reason someone doesn't, first reason first", async () => {
    const list = newList();
    const { brokerId } = await makeBroker();
    const { ownerAccountId } = await makeOwner();
    const [stopped, ownerStopped] = [mobile(), mobile()];
    const banned = `${unique("banned")}@kos.test`;
    await inTransaction(async (tx) => {
      // The same number on another guest's record, typed another way, and on an owner's.
      const d = digitsOf(stopped);
      await insertCustomer(tx, {
        name: "Dana",
        phone: `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`,
        source: "staff",
        smsOptedOutAt: YES,
      });
      await tx
        .update(ownerAccounts)
        .set({ contactPhone: ownerStopped, smsOptedOutAt: YES })
        .where(eq(ownerAccounts.id, ownerAccountId));
      await tx.insert(users).values({
        email: banned,
        name: "Sam",
        role: "customer",
        emailVerified: true,
        banned: true,
      });
    });
    const no = {
      marketingSmsConsentAt: null,
      marketingSmsConsentSource: null,
      marketingSmsConsentPhone: null,
    };
    const cases: [WhyNotTexted | null, string, Partial<NewCustomer>][] = [
      [null, mobile(), {}],
      // Off marketing email is about email.
      [null, mobile(), { marketingUnsubscribedAt: YES }],
      // A yes to trip texts and to marketing email isn't this one.
      [
        "NO_CONSENT",
        mobile(),
        {
          ...no,
          smsConsentAt: YES,
          smsConsentSource: "booking",
          marketingConsentAt: YES,
          marketingConsentSource: "news form",
        },
      ],
      ["NUMBER_CHANGED", mobile(), { phone: mobile() }],
      ["NUMBER_CHANGED", mobile(), { phone: null }],
      // Toronto, Honolulu, London, and an exchange that doesn't exist.
      ["NOT_A_US_NUMBER", "+14165550123", {}],
      ["NOT_A_US_NUMBER", "+18085550123", {}],
      ["NOT_A_US_NUMBER", "+442071234567", {}],
      ["NOT_A_US_NUMBER", "+17861234567", {}],
      ["OPTED_OUT", mobile(), { smsOptedOutAt: YES }],
      ["OPTED_OUT", stopped, {}],
      ["OPTED_OUT", ownerStopped, {}],
      ["BROKERS_CLIENT", mobile(), { brokerId }],
      ["DEACTIVATED", mobile(), { email: banned }],
    ];
    const ids: string[] = [];
    for (const [, phone, over] of cases) ids.push((await person(list, phone, over)).id);
    const rows = await db
      .select({ id: customers.id, why: whyNotTextedSql() })
      .from(customers)
      .where(inArray(customers.id, ids));
    const whyOf = new Map(rows.map((r) => [r.id, r.why]));
    expect(ids.map((id) => whyOf.get(id))).toEqual(cases.map(([why]) => why));
    expect(await countTextable(db, list)).toBe(2);
  });

  it("knows the number a yes was for, as the function does", async () => {
    const list = newList();
    const consent = "+17865550123";
    const phones: (string | null)[] = [
      consent,
      "786-555-0123",
      "1 (786) 555 0123",
      "+17865550124",
      "7865550123 x4",
      "+447865550123",
      "",
      null,
    ];
    for (const phone of phones) {
      const { id } = await person(list, consent, { phone });
      const [row] = await db
        .select({ same: consentIsForPhoneSql() })
        .from(customers)
        .where(eq(customers.id, id));
      expect([phone, row.same]).toEqual([phone, isSameNumber(phone, consent)]);
    }
    const never = await person(list, consent, {
      marketingSmsConsentAt: null,
      marketingSmsConsentSource: null,
      marketingSmsConsentPhone: null,
    });
    const [row] = await db
      .select({ same: consentIsForPhoneSql() })
      .from(customers)
      .where(eq(customers.id, never.id));
    expect(row.same).toBe(isSameNumber(consent, null));
  });

  it("counts and texts a phone two people share once", async () => {
    const [one, other] = [newList(), newList()];
    const before = await textableSizes(db);
    const shared = mobile();
    const first = await person(one, shared);
    await person(one, shared);
    await person(other, shared);
    await person(one, mobile());
    const sizes = await textableSizes(db);
    expect(sizes.all - before.all).toBe(2);
    expect(sizes.bySource[other]).toBe(1);
    expect(await countTextable(db, one)).toBe(2);

    const { campaignId } = await sent({ audience: one });
    const campaign = { id: campaignId, audience: one };
    const people = await nextToText(db, campaign, 10);
    expect(people).toHaveLength(2);
    // The oldest record with it is the one it's logged on.
    expect(people.find((p) => p.phone === shared)?.customerId).toBe(first.id);
    await texted(campaignId, first);
    expect(await next(campaign)).toHaveLength(1);
  });
});

describe("the next to text", () => {
  it("leaves out who was tried, by person or by number, and tries a turned-away one again", async () => {
    const list = newList();
    const [robin, dana, sam] = [
      await person(list, mobile()),
      await person(list, mobile()),
      await person(list, mobile()),
    ];
    const { campaignId } = await sent({ audience: list });
    const campaign = { id: campaignId, audience: list };
    expect((await next(campaign)).sort()).toEqual([robin.id, dana.id, sam.id].sort());
    expect(await next(campaign, 1)).toHaveLength(1);

    await texted(campaignId, robin);
    // Given up on: it may have gone out.
    const lost = await claimText(campaignId, dana);
    await inTransaction((tx) =>
      abandonMessage(tx, lost!.id, {
        error: "No answer",
        attemptLimit: RULES.messageRetryLimit,
        at: new Date(),
      })
    );
    for (let n = 1; n <= RULES.messageRetryLimit; n += 1) {
      expect(await next(campaign)).toEqual([sam.id]);
      const claim = await claimText(campaignId, sam);
      expect((await messageRow(claim!.id)).attempts).toBe(n);
      await mark(claim!.id, { status: "FAILED", error: "No funds" });
    }
    expect(await next(campaign)).toEqual([]);
    expect(await claimText(campaignId, sam)).toBeNull();

    // Another campaign starts over.
    const again = await sent({ audience: list });
    expect(await next({ id: again.campaignId, audience: list })).toHaveLength(3);
  });

  it("texts a person once, even when their first try failed and their number changed since", async () => {
    const list = newList();
    const robin = await person(list, mobile());
    const { campaignId } = await sent({ audience: list });
    const claim = await claimText(campaignId, robin);
    await mark(claim!.id, { status: "FAILED", error: "No funds" });
    const phone = mobile();
    await db
      .update(customers)
      .set({ phone, marketingSmsConsentPhone: phone })
      .where(eq(customers.id, robin.id));
    expect(await next({ id: campaignId, audience: list })).toEqual([]);
  });

  it("confirms a sign-up once per phone, whoever it's under", async () => {
    const list = newList();
    const phone = mobile();
    const robin = await person(list, phone);
    const waiting = async () =>
      (await peopleToConfirm(db, 10_000)).filter((p) => p.digits === robin.digits).length;
    expect(await waiting()).toBe(1);
    await inTransaction((tx) =>
      claimMessage(tx, {
        dedupeKey: textsOnKey(robin.digits),
        channel: "SMS",
        template: "guest.offer_texts_on",
        toAddress: phone,
        subject: null,
        data: { audience: "guest", payload: {} },
        links: { customerId: robin.id },
      })
    );
    expect(await waiting()).toBe(0);
    await person(list, phone);
    expect(await waiting()).toBe(0);
  });

  it("takes the yes back from every record with the number that said STOP", async () => {
    const list = newList();
    const phone = mobile();
    const robin = await person(list, phone);
    // Same number, no trip-text record of it any more: they have another number now.
    const moved = await person(list, phone, { phone: mobile() });
    const other = await person(list, mobile());
    const said = (keyword: "STOP" | "START") =>
      runUseCase(recordSmsKeyword, { phone, keyword }, systemActor("twilio-inbound"));
    await said("STOP");
    for (const { id } of [robin, moved]) {
      expect(await customerRow(id)).toMatchObject({
        marketingSmsConsentAt: null,
        marketingSmsConsentSource: null,
        marketingSmsConsentPhone: null,
      });
    }
    expect((await customerRow(robin.id)).smsOptedOutAt).not.toBeNull();
    expect((await customerRow(moved.id)).smsOptedOutAt).toBeNull();
    // START brings trip texts back, never offers.
    await said("START");
    expect(await customerRow(robin.id)).toMatchObject({
      smsOptedOutAt: null,
      marketingSmsConsentAt: null,
    });
    expect(await countTextable(db, list)).toBe(1);
    expect((await customerRow(other.id)).marketingSmsConsentAt).toEqual(YES);
  });
});

describe("what Twilio reports", () => {
  const at = new Date("2026-12-23T18:00:00Z");
  const report = (id: string, r: Parameters<typeof recordTextStatus>[2]) =>
    inTransaction((tx: Tx) => recordTextStatus(tx, id, r));
  const failed = { outcome: "FAILED", error: "Blocked by the carrier", at } as const;
  const delivered = { outcome: "DELIVERED", at } as const;

  it("keeps a delivery whatever comes after it, or before Twilio's own answer", async () => {
    const list = newList();
    const [robin, dana] = [await person(list, mobile()), await person(list, mobile())];
    const { campaignId } = await sent({ audience: list });
    const id = await texted(campaignId, robin);
    expect(await report(id, delivered)).toEqual({ toAddress: robin.phone });
    expect(await report(id, failed)).toBeNull();
    expect(await report(id, { outcome: "OPTED_OUT", at })).toBeNull();
    expect(await messageRow(id)).toMatchObject({ status: "SENT", deliveredAt: at, error: null });

    // Our own answer was lost: the text was given up on, and then it arrived.
    const lost = (await claimText(campaignId, dana))!.id;
    const giveUp = () =>
      inTransaction((tx) =>
        abandonMessage(tx, lost, {
          error: "No answer",
          attemptLimit: RULES.messageRetryLimit,
          at: new Date(),
        })
      );
    await giveUp();
    await report(lost, delivered);
    await giveUp();
    expect(await messageRow(lost)).toMatchObject({ status: "SENT", deliveredAt: at, error: null });
  });

  it("never tries a failure again, even one reported before we marked it sent", async () => {
    const list = newList();
    const robin = await person(list, mobile());
    const { campaignId } = await sent({ audience: list });
    const id = (await claimText(campaignId, robin))!.id;
    await report(id, failed);
    await mark(id, { status: "SENT" });
    expect(await messageRow(id)).toMatchObject({
      status: "FAILED",
      error: "Blocked by the carrier",
      attempts: RULES.messageRetryLimit,
      deliveredAt: null,
    });
    expect(await claimText(campaignId, robin)).toBeNull();
    expect(await next({ id: campaignId, audience: list })).toEqual([]);
  });

  it("records the STOP it says a number had texted, and knows no other row", async () => {
    const robin = await person(newList(), mobile());
    const { campaignId } = await sent();
    const id = await texted(campaignId, robin);
    await runUseCase(
      recordTextReport,
      { messageId: id, report: { outcome: "OPTED_OUT" } },
      systemActor("twilio-inbound")
    );
    expect(await messageRow(id)).toMatchObject({
      status: "SKIPPED",
      skippedReason: "sms_opted_out",
    });
    expect(await customerRow(robin.id)).toMatchObject({
      smsOptedOutAt: expect.any(Date),
      marketingSmsConsentAt: null,
    });
    expect(await report("00000000-0000-4000-8000-000000000001", delivered)).toBeNull();
  });
});

describe("a campaign's texts", () => {
  const due = async (id: string, now: Date) =>
    (await campaignsToText(db, now)).some((c) => c.id === id);
  const noon = new Date("2026-12-23T17:00:00Z");
  const after = (hours: number) => new Date(noon.getTime() + hours * 3_600_000);

  it("are due at noon after a morning email, until they're finished", async () => {
    const { campaignId } = await sent({ now: new Date("2026-12-23T14:00:00Z") });
    expect((await getCampaign(db, campaignId))?.textDueAt).toEqual(noon);
    expect(await due(campaignId, after(-1))).toBe(false);
    expect(await due(campaignId, noon)).toBe(true);
    expect(await isTextOpen(db, campaignId)).toBe(true);
    await runUseCase(finishCampaignTexts, { campaignId }, job, { now: after(1) });
    expect(await due(campaignId, after(2))).toBe(false);
    expect(await isTextOpen(db, campaignId)).toBe(false);
    // One with nobody to text is never due.
    const none = await sent({ phones: 0, now: new Date("2026-12-23T14:00:00Z") });
    expect((await getCampaign(db, none.campaignId))?.textDueAt).toBeNull();
    expect(await due(none.campaignId, after(2))).toBe(false);
  });

  it("stop when they're cancelled, once, and the results say so", async () => {
    const list = newList();
    const [robin, dana] = [await person(list, mobile()), await person(list, mobile())];
    const { campaignId, actor } = await sent({ audience: list });
    const first = await texted(campaignId, robin);
    await inTransaction((tx) => recordTextStatus(tx, first, { outcome: "DELIVERED", at: noon }));
    await mark((await claimText(campaignId, dana))!.id, { status: "FAILED", error: "No funds" });
    await runUseCase(cancelCampaignTexts, { campaignId }, actor);
    expect(await isTextOpen(db, campaignId)).toBe(false);
    await expect(runUseCase(cancelCampaignTexts, { campaignId }, actor)).rejects.toBeInstanceOf(
      ConflictError
    );
    await runUseCase(
      recordSmsKeyword,
      { phone: robin.phone, keyword: "STOP" },
      systemActor("twilio-inbound")
    );
    expect(await campaignTextResults(db, campaignId)).toEqual({
      sent: 1,
      delivered: 1,
      failed: 1,
      unsubscribed: 1,
      cancelled: true,
    });
  });

  it("go with the schedule: cancelling it leaves a draft with none due", async () => {
    const scheduledAt = new Date(Date.now() + 3 * 86_400_000);
    const { campaignId, actor, resendBroadcastId } = await sent({ scheduledAt });
    expect((await getCampaign(db, campaignId))?.textDueAt).not.toBeNull();
    await runUseCase(unscheduleCampaign, { campaignId, resendBroadcastId }, actor);
    expect(await getCampaign(db, campaignId)).toMatchObject({
      status: "DRAFT",
      textBody: "Boats are open.",
      textRecipientCount: null,
      textDueAt: null,
      textFinishedAt: null,
    });
    await runUseCase(deleteCampaignDraft, { campaignId }, actor);
    expect(await getCampaign(db, campaignId)).toBeNull();
  });

  it("keep a draft from being deleted once some went, though its email failed", async () => {
    const robin = await person(newList(), mobile());
    const { campaignId, actor, resendBroadcastId } = await sent();
    await texted(campaignId, robin);
    await runUseCase(recordFailedSend, { campaignId, resendBroadcastId, due: new Date() }, job);
    expect((await getCampaign(db, campaignId))?.status).toBe("DRAFT");
    await expect(runUseCase(deleteCampaignDraft, { campaignId }, actor)).rejects.toThrow(
      "This campaign's SMS was already sent to some people, so it's kept."
    );
  });
});

describe("a text from a guest", () => {
  const twilio = systemActor("twilio-inbound");
  const sid = () =>
    `SM${randomInt(2 ** 47)
      .toString(16)
      .padStart(32, "0")}`;
  const receive = (phone: string, id: string, body = "Can we bring a cake?") =>
    runUseCase(recordInboundText, { phone, body, sid: id, pictures: 0 }, twilio);
  const alerts = (id: string) =>
    db
      .select({ id: messages.id })
      .from(messages)
      .where(like(messages.dedupeKey, `team:guest_text:${id}%`));

  it("is a line on their trip, once per Twilio id, and a yes to texts back", async () => {
    const { actor } = await makeStaff();
    const { boatId } = await makeBoat();
    const { tripId } = await makeQuotedTrip(actor, boatId);
    await payInFull(actor, tripId);
    const phone = mobile();
    const { customerId } = (await tripRow(tripId))!;
    await db.update(customers).set({ phone }).where(eq(customers.id, customerId));

    const id = sid();
    expect(await receive(phone, id)).toEqual({ landed: "trip" });
    expect(await receive(phone, id)).toEqual({ landed: "nowhere" });
    const lines = () =>
      db
        .select({ body: chatMessages.body, byText: chatMessages.by_text })
        .from(chatMessages)
        .innerJoin(chatConversations, eq(chatConversations.id, chatMessages.conversation_id))
        .where(and(eq(chatConversations.trip_id, tripId), eq(chatMessages.sender, "GUEST")));
    expect(await lines()).toEqual([{ body: "Can we bring a cake?", byText: true }]);
    expect(await alerts(id)).toHaveLength(1);
    expect((await customerRow(customerId)).smsConsentAt).not.toBeNull();
    expect((await customerRow(customerId)).marketingSmsConsentAt).toBeNull();

    // The same words again are another text.
    expect(await receive(phone, sid())).toEqual({ landed: "trip" });
    expect(await lines()).toHaveLength(2);
  });

  it("is a new lead from a stranger, and the next one lands on it, once", async () => {
    const phone = mobile();
    expect(await receive(phone, sid(), "Do you have a boat for 12?")).toEqual({
      landed: "new lead",
    });
    const id = sid();
    expect(await receive(phone, id)).toEqual({ landed: "lead" });
    expect(await receive(phone, id)).toEqual({ landed: "nowhere" });
    const leads = await db
      .select({ id: inquiries.id, source: inquiries.source })
      .from(inquiries)
      .innerJoin(customers, eq(customers.id, inquiries.customerId))
      .where(eq(customers.phone, phone));
    expect(leads).toEqual([{ id: expect.any(String), source: "PHONE" }]);
    const received = await db
      .select({ content: events.content })
      .from(events)
      .where(and(eq(events.inquiryId, leads[0].id), eq(events.type, "contact.received")));
    expect(received).toEqual([{ content: "Can we bring a cake?" }]);
  });
});
