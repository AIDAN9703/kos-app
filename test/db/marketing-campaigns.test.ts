import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { events, marketingCampaigns } from "@/database/schema";
import { insertCustomer } from "@/features/customers/queries/customers.writes";
import { reviewOf } from "@/features/marketing/domain/campaign-review";
import {
  campaignSender,
  campaignsToFollow,
  getCampaign,
  listCampaigns,
} from "@/features/marketing/queries/campaigns.reads";
import {
  audienceSizes,
  syncedSubscribersByEmail,
} from "@/features/marketing/queries/contacts.reads";
import {
  claimCampaignSend,
  createCampaign,
  deleteCampaignDraft,
  duplicateCampaign,
  recordCampaignBroadcast,
  recordFailedSend,
  recordScheduledOutcome,
  saveCampaignDraft,
  unscheduleCampaign,
} from "@/features/marketing/use-cases";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { systemActor } from "@/shared/lib/auth/actor";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { makeStaff, unique } from "./setup";

/**
 * Campaigns' SQL on the test branch (nothing reaches Resend: the flows that
 * call it aren't run here, the use cases are given made-up broadcast ids).
 * - A new draft keeps an empty name; a copy takes the content, "(copy)", no
 *   schedule and no broadcast.
 * - A send, a schedule, a cancel and a delete are each logged on the staff
 *   member, with the campaign's id in data; "Sent by" reads the latest.
 * - The hourly job's read finds a schedule whose time has passed; Resend's
 *   "sent" makes it SENT, Resend's "canceled" a draft again.
 * - One Resend sent to nobody is found for a week, becomes a draft again and
 *   is logged on whoever sent it; never once anyone is known to have it.
 * - The audience is everyone who gets marketing email, with or without a yes
 *   on record; off the live site only the …@resend.dev ones.
 * - The Resend check's read finds subscribers with nothing waiting only.
 */

const job = systemActor("campaign-status");

async function marketer() {
  return makeStaff(["marketing"]);
}

async function draft(actor: Awaited<ReturnType<typeof marketer>>["actor"], name = "") {
  const { campaignId } = await runUseCase(
    createCampaign,
    { starter: "BLANK", offerId: null, plannedFor: null },
    actor
  );
  await runUseCase(
    saveCampaignDraft,
    {
      campaignId,
      fields: {
        name,
        subject: "Boats free in June",
        previewText: "Pick a day",
        heading: "June",
        body: "Hi {{first_name}}",
        imageUrl: "https://ik.imagekit.io/kos/marketing/june.jpg",
        buttonLabel: "See boats",
        buttonUrl: "https://example.com/boats",
        audience: "ALL",
        offerId: null,
        textBody: "",
      },
    },
    actor
  );
  return campaignId;
}

/** What a page that reads it now would show. */
const reviewNow = async (id: string) => reviewOf((await getCampaign(db, id))!, new Date());

const campaignEvents = (campaignId: string) =>
  db
    .select({ type: events.type, subjectUserId: events.subjectUserId, data: events.data })
    .from(events)
    .where(sql`${events.data} ->> 'campaignId' = ${campaignId}`)
    .orderBy(events.createdAt);

describe("drafts and copies", () => {
  it("keeps an empty name, and copies any campaign as a new draft", async () => {
    const { actor, userId } = await marketer();
    const id = await draft(actor);
    expect((await getCampaign(db, id))?.name).toBe("");

    await runUseCase(
      saveCampaignDraft,
      {
        campaignId: id,
        fields: {
          name: "June open dates",
          subject: "Boats free in June",
          previewText: "Pick a day",
          heading: "June",
          body: "Hi {{first_name}}",
          imageUrl: "https://ik.imagekit.io/kos/marketing/june.jpg",
          buttonLabel: "See boats",
          buttonUrl: "https://example.com/boats",
          audience: "ALL",
          offerId: null,
          textBody: "",
        },
      },
      actor
    );
    await runUseCase(
      claimCampaignSend,
      {
        campaignId: id,
        reviewed: await reviewNow(id),
        recipientCount: 3,
        textRecipientCount: null,
        scheduledAt: null,
      },
      actor
    );
    await runUseCase(
      recordCampaignBroadcast,
      { campaignId: id, resendBroadcastId: "b_test" },
      actor
    );

    const other = await marketer();
    const { campaignId: copyId } = await runUseCase(
      duplicateCampaign,
      { campaignId: id },
      other.actor
    );
    const copy = await getCampaign(db, copyId);
    expect(copy).toMatchObject({
      name: "June open dates (copy)",
      subject: "Boats free in June",
      previewText: "Pick a day",
      heading: "June",
      body: "Hi {{first_name}}",
      imageUrl: "https://ik.imagekit.io/kos/marketing/june.jpg",
      buttonLabel: "See boats",
      buttonUrl: "https://example.com/boats",
      audience: "ALL",
      status: "DRAFT",
      resendBroadcastId: null,
      scheduledAt: null,
      sentAt: null,
      recipientCount: null,
      textRecipientCount: null,
    });
    const [row] = await db
      .select({ createdBy: marketingCampaigns.createdBy })
      .from(marketingCampaigns)
      .where(eq(marketingCampaigns.id, copyId));
    expect(row.createdBy).toBe(other.userId);
    expect(row.createdBy).not.toBe(userId);

    // The send was logged; the copy wasn't.
    expect(await campaignEvents(id)).toEqual([
      expect.objectContaining({ type: EVENT_TYPES.CAMPAIGN_SENT, subjectUserId: userId }),
    ]);
    expect(await campaignEvents(copyId)).toEqual([]);
    expect(await campaignSender(db, id)).toMatchObject({ how: "sent" });
  });
});

describe("the campaign history", () => {
  it("logs a schedule, its cancel and a delete on whoever did each", async () => {
    const robin = await marketer();
    const dana = await marketer();
    const id = await draft(robin.actor, "Fall");
    const at = new Date(Date.now() + 86_400_000);

    await runUseCase(
      claimCampaignSend,
      {
        campaignId: id,
        reviewed: await reviewNow(id),
        recipientCount: 2,
        textRecipientCount: null,
        scheduledAt: at,
      },
      robin.actor
    );
    await runUseCase(
      recordCampaignBroadcast,
      { campaignId: id, resendBroadcastId: "b_sched" },
      robin.actor
    );
    const sender = await campaignSender(db, id);
    expect(sender?.how).toBe("scheduled");
    expect(sender?.name).toMatch(/^Staff staff-/);

    await runUseCase(
      unscheduleCampaign,
      { campaignId: id, resendBroadcastId: "b_sched" },
      dana.actor
    );
    expect(await getCampaign(db, id)).toMatchObject({
      status: "DRAFT",
      resendBroadcastId: null,
      scheduledAt: null,
    });
    await runUseCase(deleteCampaignDraft, { campaignId: id }, dana.actor);

    const logged = await campaignEvents(id);
    expect(logged.map((e) => [e.type, e.subjectUserId])).toEqual([
      [EVENT_TYPES.CAMPAIGN_SCHEDULED, robin.userId],
      [EVENT_TYPES.CAMPAIGN_UNSCHEDULED, dana.userId],
      [EVENT_TYPES.CAMPAIGN_DELETED, dana.userId],
    ]);
    expect(logged[2].data).toMatchObject({ campaignId: id, name: "Fall" });
    // The campaign is gone; its history stays with the staff members.
    expect(await getCampaign(db, id)).toBeNull();
  });
});

describe("the hourly job's follow-up", () => {
  it("finds a schedule whose time has passed, and follows Resend's word", async () => {
    const { actor } = await marketer();
    const sentId = await draft(actor, "Gone out");
    const cancelledId = await draft(actor, "Cancelled in Resend");
    const later = await draft(actor, "Not yet");
    const past = new Date(Date.now() - 3_600_000);
    for (const [id, when] of [
      [sentId, past],
      [cancelledId, past],
      [later, new Date(Date.now() + 86_400_000)],
    ] as const) {
      await runUseCase(
        claimCampaignSend,
        {
          campaignId: id,
          reviewed: await reviewNow(id),
          recipientCount: 1,
          textRecipientCount: null,
          scheduledAt: when,
        },
        actor
      );
      await runUseCase(
        recordCampaignBroadcast,
        { campaignId: id, resendBroadcastId: `b_${id}` },
        actor
      );
    }

    const due = (await campaignsToFollow(db, new Date(), 1000)).map((c) => c.id);
    expect(due).toEqual(expect.arrayContaining([sentId, cancelledId]));
    expect(due).not.toContain(later);

    const sentAt = new Date(Date.now() - 3_000_000);
    expect(
      await runUseCase(
        recordScheduledOutcome,
        { campaignId: sentId, resendBroadcastId: `b_${sentId}`, outcome: "SENT", sentAt },
        job
      )
    ).toEqual({ changed: true });
    expect(await getCampaign(db, sentId)).toMatchObject({ status: "SENT", sentAt });

    expect(
      await runUseCase(
        recordScheduledOutcome,
        {
          campaignId: cancelledId,
          resendBroadcastId: `b_${cancelledId}`,
          outcome: "DRAFT",
          sentAt: null,
        },
        job
      )
    ).toEqual({ changed: true });
    expect(await getCampaign(db, cancelledId)).toMatchObject({
      status: "DRAFT",
      resendBroadcastId: null,
      scheduledAt: null,
    });

    // A second run changes nothing, and neither change was logged on anyone.
    expect(
      await runUseCase(
        recordScheduledOutcome,
        { campaignId: sentId, resendBroadcastId: `b_${sentId}`, outcome: "SENT", sentAt },
        job
      )
    ).toEqual({ changed: false });
    const jobEvents = await db
      .select({ id: events.id })
      .from(events)
      .where(
        and(
          sql`${events.data} ->> 'campaignId' IN (${sentId}, ${cancelledId})`,
          eq(events.actorKind, "SYSTEM")
        )
      );
    expect(jobEvents).toEqual([]);

    // Tidy: the one still scheduled goes back to a draft.
    await runUseCase(
      unscheduleCampaign,
      { campaignId: later, resendBroadcastId: `b_${later}` },
      actor
    );
  });
});

describe("a campaign Resend took and sent to nobody", () => {
  it("is found, becomes a draft again, and its page can say so until it's sent again", async () => {
    const { actor } = await marketer();
    const id = await draft(actor, "Holiday");
    const broadcastId = `b_${id}`;
    const claim = async () =>
      runUseCase(
        claimCampaignSend,
        {
          campaignId: id,
          reviewed: await reviewNow(id),
          recipientCount: 1,
          textRecipientCount: null,
          scheduledAt: null,
        },
        actor
      );
    await claim();
    await runUseCase(
      recordCampaignBroadcast,
      { campaignId: id, resendBroadcastId: broadcastId },
      actor
    );

    const followed = (await campaignsToFollow(db, new Date(), 1000)).find((c) => c.id === id);
    expect(followed).toMatchObject({ status: "SENT", resendBroadcastId: broadcastId });
    expect(followed?.due).toBeInstanceOf(Date);
    const week = new Date(Date.now() + 8 * 86_400_000);
    expect((await campaignsToFollow(db, week, 1000)).map((c) => c.id)).not.toContain(id);

    const failed = { campaignId: id, resendBroadcastId: broadcastId, due: followed!.due };
    expect(await runUseCase(recordFailedSend, failed, job)).toEqual({ changed: true });
    expect(await getCampaign(db, id)).toMatchObject({
      status: "DRAFT",
      resendBroadcastId: null,
      failedSend: followed!.due,
    });
    const listed = async () => (await listCampaigns(db)).find((c) => c.id === id);
    expect((await listed())?.failedSend).toEqual(followed!.due);
    const [line] = await db
      .select({ on: events.subjectUserId, by: events.actorKind })
      .from(events)
      .where(
        and(
          eq(events.type, EVENT_TYPES.CAMPAIGN_FAILED),
          sql`${events.data} ->> 'campaignId' = ${id}`
        )
      );
    expect(line).toEqual({ on: actor.userId, by: "SYSTEM" });
    expect(await runUseCase(recordFailedSend, failed, job)).toEqual({ changed: false });

    // Sent again, and this one reached people: nothing to say, and nothing to undo.
    await claim();
    await runUseCase(
      recordCampaignBroadcast,
      { campaignId: id, resendBroadcastId: `${broadcastId}_2` },
      actor
    );
    expect((await getCampaign(db, id))?.failedSend).toBeNull();
    expect((await listed())?.failedSend).toBeNull();
    await db
      .update(marketingCampaigns)
      .set({ deliveredCount: 1 })
      .where(eq(marketingCampaigns.id, id));
    expect(
      await runUseCase(recordFailedSend, { ...failed, resendBroadcastId: `${broadcastId}_2` }, job)
    ).toEqual({ changed: false });
    expect((await campaignsToFollow(db, new Date(), 1000)).map((c) => c.id)).not.toContain(id);
  });
});

describe("honest counts off production, and the Resend check's read", () => {
  it("counts only test addresses when asked, and finds only synced subscribers", async () => {
    const list = `import:${unique("List")}`;
    const before = await audienceSizes(db, true);
    const now = new Date();
    const subscribed = { marketingConsentAt: now, marketingConsentSource: "test" };
    const test = `${unique("robin")}@resend.dev`;
    const pendingTest = `${unique("sam")}@resend.dev`;
    const real = `${unique("dana")}@example.test`;
    await inTransaction(async (tx) => {
      await insertCustomer(tx, {
        name: "Robin",
        email: test,
        source: list,
        ...subscribed,
        resendSyncedAt: now,
        resendContactId: unique("contact"),
      });
      // Nothing on record: on the list all the same.
      await insertCustomer(tx, { name: "Sam", email: pendingTest, source: list });
      await insertCustomer(tx, {
        name: "Dana",
        email: real,
        source: list,
        ...subscribed,
        resendSyncedAt: now,
      });
    });

    // Robin is the only one Resend has a contact for: a campaign that goes now reaches one.
    expect(await audienceSizes(db, false, list)).toMatchObject({ all: 3, ready: 1 });
    expect(await audienceSizes(db, true, list)).toMatchObject({ all: 2, ready: 1 });
    const after = await audienceSizes(db, true);
    expect(after.lists.find((l) => l.source === list)?.subscribed).toBe(2);
    expect(after.all - before.all).toBe(2);
    expect((await audienceSizes(db, false)).lists.find((l) => l.source === list)?.subscribed).toBe(
      3
    );

    const found = await syncedSubscribersByEmail(db, [test, pendingTest, real], true);
    expect(found.map((c) => c.email)).toEqual([test]);
    const everywhere = await syncedSubscribersByEmail(db, [test, pendingTest, real], false);
    expect(everywhere.map((c) => c.email).sort()).toEqual([real, test].sort());
  });
});
