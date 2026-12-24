import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import { systemActor, type Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, UserFacingError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import { CHANGED_SINCE, reviewOf } from "../domain/campaign-review";
import type { Campaign, CampaignFields, CampaignOffer } from "../marketing.types";

/** The campaign use cases against an in-memory campaign table and history log. */
const store = vi.hoisted(() => ({
  campaigns: [] as Record<string, unknown>[],
  inserted: [] as Record<string, unknown>[],
  events: [] as Record<string, unknown>[],
  /** getOfferSummary's answer, and what ran against the offer and the claim, in order. */
  offer: null as Record<string, unknown> | null,
  calls: [] as string[],
  /** campaignSenderId's answer. */
  sender: "admin-1" as string | null,
  /** Campaigns some of whose texts went. */
  texted: [] as string[],
}));

vi.mock("@/features/history/log", () => ({
  logEvent: async (_ctx: unknown, e: Record<string, unknown>) => {
    store.events.push(e);
    return `event-${store.events.length}`;
  },
}));

const find = (id: string) => store.campaigns.find((c) => c.id === id);

vi.mock("../queries/campaigns.reads", () => ({
  getCampaign: async (_q: unknown, id: string) => {
    const c = find(id);
    return c ? { ...c } : null;
  },
  campaignSenderId: async () => store.sender,
}));

vi.mock("../queries/campaign-texts.reads", () => ({
  hasTexts: async (_q: unknown, id: string) => store.texted.includes(id),
}));

vi.mock("@/features/offers/queries/offers.reads", () => ({
  getOfferSummary: async () => store.offer,
}));
vi.mock("@/features/offers/queries/offers.writes", () => ({
  lockOffer: async (_tx: unknown, id: string) => void store.calls.push(`lock ${id}`),
}));

vi.mock("../queries/campaigns.writes", () => ({
  updateDraft: async (_tx: unknown, id: string, fields: Record<string, unknown>) => {
    const c = find(id);
    if (!c || c.status !== "DRAFT") return false;
    Object.assign(c, fields);
    return true;
  },
  planDraft: async (_tx: unknown, id: string, plannedFor: string | null) => {
    const c = find(id);
    if (!c || c.status !== "DRAFT") return false;
    c.plannedFor = plannedFor;
    return true;
  },
  insertCampaign: async (_tx: unknown, row: Record<string, unknown>) => {
    store.inserted.push(row);
    return `new-${store.inserted.length}`;
  },
  deleteDraft: async (_tx: unknown, id: string) => {
    const c = find(id);
    if (!c || c.status !== "DRAFT") return false;
    store.campaigns = store.campaigns.filter((x) => x !== c);
    return true;
  },
  claimSend: async () => {
    store.calls.push("claim");
    return true;
  },
  releaseClaim: async () => true,
  setBroadcastId: async (_tx: unknown, id: string, broadcastId: string, textDueAt: Date | null) => {
    const c = find(id);
    if (c && c.status !== "DRAFT") Object.assign(c, { resendBroadcastId: broadcastId, textDueAt });
  },
  finishTexts: async (_tx: unknown, id: string, now: Date) => {
    const c = find(id);
    if (!c || c.textDueAt === null || c.textFinishedAt !== null) return false;
    c.textFinishedAt = now;
    return true;
  },
  unschedule: async (_tx: unknown, id: string, broadcastId: string) => {
    const c = find(id);
    if (!c || c.status !== "SCHEDULED" || c.resendBroadcastId !== broadcastId) return false;
    Object.assign(c, { status: "DRAFT", resendBroadcastId: null, scheduledAt: null });
    return true;
  },
  undoFailedSend: async (_tx: unknown, id: string, broadcastId: string) => {
    const c = find(id);
    if (!c || c.status === "DRAFT" || c.resendBroadcastId !== broadcastId) return false;
    Object.assign(c, { status: "DRAFT", resendBroadcastId: null, scheduledAt: null });
    return true;
  },
  markScheduledSent: async (
    _tx: unknown,
    id: string,
    broadcastId: string,
    sentAt: Date
  ): Promise<boolean> => {
    const c = find(id);
    if (!c || c.status !== "SCHEDULED" || c.resendBroadcastId !== broadcastId) return false;
    Object.assign(c, { status: "SENT", sentAt });
    return true;
  },
}));

const {
  cancelCampaignTexts,
  claimCampaignSend,
  createCampaign,
  duplicateCampaign,
  deleteCampaignDraft,
  planCampaign,
  recordCampaignBroadcast,
  recordFailedSend,
  recordScheduledOutcome,
  saveCampaignDraft,
  unscheduleCampaign,
} = await import("./index");

const now = new Date("2026-12-22T15:00:00.000Z");
const tx = { name: "tx" } as unknown as Tx;
const robin: Actor = { kind: "STAFF", userId: "staff-robin", roles: ["marketing"] };
const broker: Actor = { kind: "STAFF", userId: "broker-1", roles: ["broker"] };
const job = systemActor("campaign-status");
const ctx = (actor: Actor = robin): Ctx => ({ tx, actor, now, after: () => {} });

function seed(c: Partial<Campaign>): Campaign {
  const row: Campaign = {
    id: "camp-1",
    name: "June open dates",
    subject: "Boats free in June",
    previewText: "Pick a day",
    heading: "June",
    body: "Hi {{first_name}}",
    imageUrl: "https://ik.imagekit.io/kos/marketing/june.jpg",
    buttonLabel: "See boats",
    buttonUrl: "https://example.com/boats",
    audience: "import:Boat show",
    offerId: null,
    offer: null,
    offerCode: null,
    plannedFor: null,
    results: null,
    status: "DRAFT",
    resendBroadcastId: null,
    scheduledAt: null,
    sentAt: null,
    failedSend: null,
    recipientCount: null,
    textBody: "",
    textRecipientCount: null,
    textDueAt: null,
    textFinishedAt: null,
    updatedAt: new Date("2026-12-01T00:00:00Z"),
    ...c,
  };
  store.campaigns.push(row as unknown as Record<string, unknown>);
  return row;
}

beforeEach(() => {
  store.campaigns = [];
  store.texted = [];
  store.inserted = [];
  store.events = [];
  store.offer = null;
  store.calls = [];
});

const holiday: CampaignOffer = {
  id: "offer-1",
  code: "HOLIDAY",
  name: "Holiday offer",
  gives: "10% off the charter",
  openTo: "ANYONE",
  startsAt: new Date("2026-12-20T05:00:00.000Z"),
  endsAt: new Date("2027-01-05T04:59:59.999Z"), // the end of January 4
  status: "LIVE",
};

describe("createCampaign", () => {
  it("starts from scratch empty, its name too, not 'Untitled campaign'", async () => {
    await createCampaign(ctx(), { starter: "BLANK", offerId: null, plannedFor: null });
    expect(store.inserted).toEqual([
      {
        name: "",
        createdBy: "staff-robin",
        now,
        content: { offerId: null },
        plannedFor: null,
      },
    ]);
  });

  it("starts from a starter's words, with the offer and the day it was given", async () => {
    store.offer = { ...holiday };
    await createCampaign(ctx(), {
      starter: "HOLIDAY",
      offerId: holiday.id,
      plannedFor: "2026-12-22", // today
    });
    expect(store.inserted[0]).toMatchObject({
      name: "Holiday offer",
      content: { heading: "Happy holidays from KOS Yachts", offerId: holiday.id },
      plannedFor: "2026-12-22",
    });
  });

  it("refuses an offer that can't go in an email, and a day that has passed", async () => {
    const start = (plannedFor: string | null = null) =>
      createCampaign(ctx(), { starter: "HOLIDAY", offerId: holiday.id, plannedFor });
    for (const offer of [
      null, // deleted meanwhile
      { ...holiday, status: "TURNED_OFF" },
      { ...holiday, openTo: "PICKED" },
    ]) {
      store.offer = offer;
      await expect(start()).rejects.toMatchObject({
        fieldErrors: { offerId: [expect.any(String)] },
      });
    }
    store.offer = { ...holiday };
    await expect(start("2026-12-21")).rejects.toThrow("This date has passed. Select another date.");
    expect(store.inserted).toEqual([]);
  });
});

describe("planCampaign", () => {
  it("plans a draft for a day, or for none", async () => {
    seed({});
    await planCampaign(ctx(), { campaignId: "camp-1", day: "2026-12-24" });
    expect(find("camp-1")?.plannedFor).toBe("2026-12-24");
    await planCampaign(ctx(), { campaignId: "camp-1", day: null });
    expect(find("camp-1")?.plannedFor).toBeNull();
  });

  it("refuses a day that has passed, and one that isn't a draft", async () => {
    seed({ status: "SCHEDULED" });
    const plan = (day: string) => planCampaign(ctx(), { campaignId: "camp-1", day });
    await expect(plan("2026-12-21")).rejects.toThrow("This date has passed. Select another date.");
    await expect(plan("2026-12-24")).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("the offer on a draft", () => {
  const save = (c: Campaign, fields: Partial<CampaignFields>) =>
    saveCampaignDraft(ctx(), { campaignId: c.id, fields: { ...c, ...fields } });

  it("is checked when it's picked, not on every save after", async () => {
    const draft = seed({});
    store.offer = { ...holiday };
    await save(draft, { offerId: holiday.id });
    expect(find("camp-1")?.offerId).toBe(holiday.id);
    // It ends while the draft waits: the words still save, and the send says so.
    store.offer = { ...holiday, status: "ENDED" };
    await save(draft, { offerId: holiday.id, heading: "New words" });
    expect(find("camp-1")?.heading).toBe("New words");
    await expect(save(draft, { offerId: "offer-2" })).rejects.toThrow(/can't be used in an email/);
  });
});

describe("claimCampaignSend", () => {
  /** From a page that showed it as it's saved, with `seen` over it. */
  const claim = (
    scheduledAt: Date | null = null,
    seen: Partial<Campaign> = {},
    textRecipientCount: number | null = null
  ) => {
    const reviewed = reviewOf({ ...(find("camp-1") as unknown as Campaign), ...seen }, now);
    return claimCampaignSend(ctx(), {
      campaignId: "camp-1",
      reviewed,
      recipientCount: 5,
      textRecipientCount,
      scheduledAt,
    });
  };

  it("holds the offer's row after the campaign's, and returns what goes out", async () => {
    seed({ offerId: holiday.id, offer: holiday });
    expect(await claim()).toMatchObject({ id: "camp-1", offer: { code: "HOLIDAY" } });
    expect(store.calls).toEqual(["claim", `lock ${holiday.id}`]);
  });

  it("refuses a code that won't work when the email goes", async () => {
    seed({ offerId: holiday.id, offer: holiday });
    const afterItEnds = new Date("2027-01-05T14:00:00.000Z");
    await expect(claim(afterItEnds)).rejects.toBeInstanceOf(UserFacingError);
    await expect(claim(afterItEnds)).rejects.toThrow(/^HOLIDAY ends on Jan 4/);
  });

  it("refuses a code that ends between the email and its texts, if any go", async () => {
    seed({ offerId: holiday.id, offer: holiday, textBody: "Boats are open." });
    // 9 PM in Miami on its last day: the texts would start at noon the day after.
    const lastEvening = new Date("2027-01-05T02:00:00.000Z");
    await expect(claim(lastEvening, {}, 40)).rejects.toThrow(
      /^HOLIDAY ends on Jan 4, before the SMS is sent/
    );
    expect(await claim(lastEvening, {}, 0)).toMatchObject({ id: "camp-1" });
  });

  it("refuses one saved since the sender looked: its list, its words or its offer", async () => {
    seed({ offerId: holiday.id, offer: holiday });
    for (const seen of [
      { textBody: "Another text" },
      { audience: "ALL" },
      { body: "Other words" },
      { offer: { ...holiday, endsAt: null } },
    ]) {
      await expect(claim(null, seen)).rejects.toThrow(CHANGED_SINCE);
    }
  });

  it("asks nothing of the offers for a campaign without one", async () => {
    seed({});
    expect(await claim()).toMatchObject({ id: "camp-1", offer: null });
    expect(store.calls).toEqual(["claim"]);
  });
});

describe("duplicateCampaign", () => {
  it("copies a sent campaign into a new draft by whoever copied it", async () => {
    seed({
      status: "SENT",
      resendBroadcastId: "b_1",
      sentAt: new Date("2026-12-10T14:00:00Z"),
      recipientCount: 120,
      offerId: "offer-1",
      plannedFor: "2026-12-10",
    });
    expect(await duplicateCampaign(ctx(), { campaignId: "camp-1" })).toEqual({
      campaignId: "new-1",
    });
    expect(store.inserted).toEqual([
      {
        name: "June open dates (copy)",
        createdBy: "staff-robin",
        now,
        content: {
          subject: "Boats free in June",
          previewText: "Pick a day",
          heading: "June",
          body: "Hi {{first_name}}",
          imageUrl: "https://ik.imagekit.io/kos/marketing/june.jpg",
          buttonLabel: "See boats",
          buttonUrl: "https://example.com/boats",
          audience: "import:Boat show",
          offerId: "offer-1",
          textBody: "",
        },
      },
    ]);
  });

  it("copies a scheduled one or a draft too, never its schedule or broadcast", async () => {
    seed({ status: "SCHEDULED", resendBroadcastId: "b_1", scheduledAt: now });
    await duplicateCampaign(ctx(), { campaignId: "camp-1" });
    const [copy] = store.inserted;
    expect(copy).not.toHaveProperty("status");
    expect(copy.content).not.toHaveProperty("resendBroadcastId");
    expect(copy.content).not.toHaveProperty("scheduledAt");
  });

  it("is gated like a new draft, and needs the campaign to exist", async () => {
    seed({});
    await expect(duplicateCampaign(ctx(broker), { campaignId: "camp-1" })).rejects.toMatchObject({
      status: 403,
    });
    await expect(duplicateCampaign(ctx(), { campaignId: "nope" })).rejects.toBeInstanceOf(
      AccessDenied
    );
    expect(store.inserted).toEqual([]);
  });
});

describe("the campaign history", () => {
  it("logs a send on the staff member who sent it, with the campaign's id and name", async () => {
    seed({ status: "SENT", recipientCount: 120 });
    await recordCampaignBroadcast(ctx(), { campaignId: "camp-1", resendBroadcastId: "b_1" });
    expect(store.events).toEqual([
      {
        subjectUserId: "staff-robin",
        type: "campaign.sent",
        summary: "Sent “June open dates” to 120 people",
        data: {
          campaignId: "camp-1",
          name: "June open dates",
          recipients: 120,
          scheduledAt: null,
          resendBroadcastId: "b_1",
        },
      },
    ]);
    expect(find("camp-1")?.resendBroadcastId).toBe("b_1");
  });

  it("logs a schedule, with when", async () => {
    const at = new Date("2026-12-24T14:00:00.000Z");
    seed({ status: "SCHEDULED", recipientCount: 1, scheduledAt: at });
    await recordCampaignBroadcast(ctx(), { campaignId: "camp-1", resendBroadcastId: "b_1" });
    expect(store.events[0]).toMatchObject({
      type: "campaign.scheduled",
      summary: "Scheduled “June open dates” to 1 person for Thu, Dec 24, 9:00 AM ET",
      data: { campaignId: "camp-1", scheduledAt: at },
    });
  });

  it("logs a send Resend didn't answer, keeping the claim", async () => {
    seed({ status: "SENT", recipientCount: 5 });
    await recordCampaignBroadcast(ctx(), { campaignId: "camp-1", resendBroadcastId: null });
    expect(find("camp-1")?.resendBroadcastId).toBeNull();
    expect(store.events[0]).toMatchObject({
      type: "campaign.sent",
      summary: "Sent “June open dates” to 5 people, but Resend didn't answer",
      data: { resendBroadcastId: null, resendAnswered: false },
    });
  });

  it("logs nothing for a campaign that is a draft again", async () => {
    seed({});
    await recordCampaignBroadcast(ctx(), { campaignId: "camp-1", resendBroadcastId: "b_1" });
    expect(store.events).toEqual([]);
  });

  it("logs a cancelled schedule, and only for the schedule it was given", async () => {
    const at = new Date("2026-12-24T14:00:00.000Z");
    seed({ status: "SCHEDULED", resendBroadcastId: "b_1", scheduledAt: at, name: "" });
    await expect(
      unscheduleCampaign(ctx(), { campaignId: "camp-1", resendBroadcastId: "b_2" })
    ).rejects.toBeInstanceOf(ConflictError);
    expect(store.events).toEqual([]);
    await unscheduleCampaign(ctx(), { campaignId: "camp-1", resendBroadcastId: "b_1" });
    expect(find("camp-1")?.status).toBe("DRAFT");
    expect(store.events).toEqual([
      {
        subjectUserId: "staff-robin",
        type: "campaign.unscheduled",
        // No name: the subject names it.
        summary: "Cancelled the schedule of “Boats free in June”",
        data: { campaignId: "camp-1", name: "", scheduledAt: at, resendBroadcastId: "b_1" },
      },
    ]);
  });

  it("logs a deleted draft; a sent campaign can't be deleted", async () => {
    seed({});
    await deleteCampaignDraft(ctx(), { campaignId: "camp-1" });
    expect(store.campaigns).toEqual([]);
    expect(store.events).toEqual([
      {
        subjectUserId: "staff-robin",
        type: "campaign.deleted",
        summary: "Deleted the draft “June open dates”",
        data: { campaignId: "camp-1", name: "June open dates" },
      },
    ]);

    seed({ id: "camp-2", status: "SENT" });
    await expect(deleteCampaignDraft(ctx(), { campaignId: "camp-2" })).rejects.toBeInstanceOf(
      ConflictError
    );
    expect(store.events).toHaveLength(1);
  });
});

describe("a campaign's SMS", () => {
  const record = (resendBroadcastId: string | null = "b_1") =>
    recordCampaignBroadcast(ctx(), { campaignId: "camp-1", resendBroadcastId });

  it("is due with the email, in the hours texts may go", async () => {
    // 10 AM in Miami: noon.
    seed({ status: "SENT", textBody: "Boats are open.", textRecipientCount: 40 });
    await record();
    expect(find("camp-1")?.textDueAt).toEqual(new Date("2026-12-22T17:00:00Z"));
    store.campaigns = [];
    const scheduledAt = new Date("2026-12-24T19:00:00.000Z");
    seed({ status: "SCHEDULED", textRecipientCount: 40, scheduledAt });
    await record();
    expect(find("camp-1")?.textDueAt).toEqual(scheduledAt);
  });

  it("is never due with nobody to text, or when Resend didn't answer", async () => {
    for (const [count, answer] of [
      [null, "b_1"],
      [0, "b_1"],
      [40, null],
    ] as const) {
      store.campaigns = [];
      seed({ status: "SENT", textRecipientCount: count });
      await record(answer);
      expect(find("camp-1")?.textDueAt).toBeNull();
    }
  });

  it("can be cancelled until it's done, and the history says who did", async () => {
    seed({ status: "SENT", textRecipientCount: 40, textDueAt: now });
    const cancel = (actor?: Actor) => cancelCampaignTexts(ctx(actor), { campaignId: "camp-1" });
    await expect(cancel(broker)).rejects.toMatchObject({ status: 403 });
    await cancel();
    expect(find("camp-1")?.textFinishedAt).toEqual(now);
    expect(store.events).toEqual([
      {
        subjectUserId: "staff-robin",
        type: "campaign.text_cancelled",
        summary: "Cancelled the SMS of “June open dates”",
        data: { campaignId: "camp-1", name: "June open dates" },
      },
    ]);
    await expect(cancel()).rejects.toThrow("This campaign's SMS has already been sent.");
    expect(store.events).toHaveLength(1);
  });

  it("keeps a draft some of whose texts went: they are its record", async () => {
    seed({});
    store.texted = ["camp-1"];
    await expect(deleteCampaignDraft(ctx(), { campaignId: "camp-1" })).rejects.toThrow(
      "This campaign's SMS was already sent to some people, so it's kept."
    );
    expect(store.campaigns).toHaveLength(1);
  });
});

describe("recordFailedSend (the hourly job)", () => {
  const due = new Date("2026-12-22T14:00:00Z");
  const failed = { campaignId: "camp-1", resendBroadcastId: "b_1", due };

  it("makes it a draft again, and says so on whoever sent it", async () => {
    store.sender = "admin-1";
    seed({ status: "SENT", resendBroadcastId: "b_1" });
    expect(await recordFailedSend(ctx(job), failed)).toEqual({ changed: true });
    expect(find("camp-1")).toMatchObject({ status: "DRAFT", resendBroadcastId: null });
    expect(store.events).toEqual([
      expect.objectContaining({
        subjectUserId: "admin-1",
        type: "campaign.failed",
        data: expect.objectContaining({ campaignId: "camp-1", due }),
      }),
    ]);
  });

  it("logs nothing when it changed meanwhile, or when nobody is on record", async () => {
    seed({ status: "SCHEDULED", resendBroadcastId: "b_new" });
    expect(await recordFailedSend(ctx(job), failed)).toEqual({ changed: false });
    store.sender = null;
    expect(await recordFailedSend(ctx(job), { ...failed, resendBroadcastId: "b_new" })).toEqual({
      changed: true,
    });
    expect(store.events).toEqual([]);
  });
});

describe("recordScheduledOutcome (the hourly job)", () => {
  const scheduled = () =>
    seed({
      status: "SCHEDULED",
      resendBroadcastId: "b_1",
      scheduledAt: new Date("2026-12-22T14:00:00Z"),
    });

  it("marks a campaign Resend sent as SENT, at Resend's time, logging nothing", async () => {
    scheduled();
    const sentAt = new Date("2026-12-22T14:01:00Z");
    expect(
      await recordScheduledOutcome(ctx(job), {
        campaignId: "camp-1",
        resendBroadcastId: "b_1",
        outcome: "SENT",
        sentAt,
      })
    ).toEqual({ changed: true });
    expect(find("camp-1")).toMatchObject({ status: "SENT", sentAt });
    expect(store.events).toEqual([]);
  });

  it("uses the run's time when there is no sent time", async () => {
    scheduled();
    await recordScheduledOutcome(ctx(job), {
      campaignId: "camp-1",
      resendBroadcastId: "b_1",
      outcome: "SENT",
      sentAt: null,
    });
    expect(find("camp-1")?.sentAt).toEqual(now);
  });

  it("makes a campaign cancelled in Resend a draft again, with its broadcast cleared", async () => {
    scheduled();
    expect(
      await recordScheduledOutcome(ctx(job), {
        campaignId: "camp-1",
        resendBroadcastId: "b_1",
        outcome: "DRAFT",
        sentAt: null,
      })
    ).toEqual({ changed: true });
    expect(find("camp-1")).toMatchObject({ status: "DRAFT", resendBroadcastId: null });
  });

  it("leaves a campaign that changed meanwhile as it is", async () => {
    seed({ status: "SCHEDULED", resendBroadcastId: "b_new" });
    expect(
      await recordScheduledOutcome(ctx(job), {
        campaignId: "camp-1",
        resendBroadcastId: "b_1",
        outcome: "SENT",
        sentAt: null,
      })
    ).toEqual({ changed: false });
    expect(find("camp-1")?.status).toBe("SCHEDULED");
  });
});
