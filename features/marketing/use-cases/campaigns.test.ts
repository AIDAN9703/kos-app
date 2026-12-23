import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import { systemActor, type Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import type { Campaign } from "../marketing.types";

/** The campaign use cases against an in-memory campaign table and history log. */
const store = vi.hoisted(() => ({
  campaigns: [] as Record<string, unknown>[],
  inserted: [] as Record<string, unknown>[],
  events: [] as Record<string, unknown>[],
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
}));

vi.mock("../queries/campaigns.writes", () => ({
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
  claimSend: async () => true,
  releaseClaim: async () => true,
  setBroadcastId: async (_tx: unknown, id: string, broadcastId: string) => {
    const c = find(id);
    if (c && c.status !== "DRAFT") c.resendBroadcastId = broadcastId;
  },
  unschedule: async (_tx: unknown, id: string, broadcastId: string) => {
    const c = find(id);
    if (!c || c.status !== "SCHEDULED" || c.resendBroadcastId !== broadcastId) return false;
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
  createCampaign,
  duplicateCampaign,
  deleteCampaignDraft,
  recordCampaignBroadcast,
  recordScheduledOutcome,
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
    status: "DRAFT",
    resendBroadcastId: null,
    scheduledAt: null,
    sentAt: null,
    recipientCount: null,
    updatedAt: new Date("2026-12-01T00:00:00Z"),
    ...c,
  };
  store.campaigns.push(row as unknown as Record<string, unknown>);
  return row;
}

beforeEach(() => {
  store.campaigns = [];
  store.inserted = [];
  store.events = [];
});

describe("createCampaign", () => {
  it("saves an empty name as it is, not 'Untitled campaign'", async () => {
    await createCampaign(ctx(), { name: "  " });
    expect(store.inserted).toEqual([{ name: "", createdBy: "staff-robin", now }]);
  });
});

describe("duplicateCampaign", () => {
  it("copies a sent campaign into a new draft by whoever copied it", async () => {
    seed({
      status: "SENT",
      resendBroadcastId: "b_1",
      sentAt: new Date("2026-12-10T14:00:00Z"),
      recipientCount: 120,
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
