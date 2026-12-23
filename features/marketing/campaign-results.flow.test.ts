import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";

/** Copying Resend's counts onto the campaigns, with Resend and the database stood in. */
const m = vi.hoisted(() => ({
  broadcasts: [] as { id: string; resendBroadcastId: string; since: Date }[],
  campaign: null as Record<string, unknown> | null,
  sentSince: vi.fn(),
  getBroadcastResults: vi.fn(),
  runUseCase: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("./queries/campaigns.reads", () => ({
  broadcastsSentSince: async (_q: unknown, since: Date) => {
    m.sentSince(since);
    return m.broadcasts;
  },
  getCampaign: async () => m.campaign,
}));
vi.mock("./resend-marketing.service", () => ({
  METRICS_MAX_IDS: 100,
  getBroadcastResults: m.getBroadcastResults,
}));
vi.mock("./use-cases", () => ({ recordCampaignResults: "recordCampaignResults" }));

import { refreshCampaignResultsFlow, refreshRecentResultsFlow } from "./campaign-results.flow";

const now = new Date("2026-12-23T15:00:00.000Z");
const at = (iso: string) => new Date(iso);
const counts = {
  delivered: 97,
  opened: 40,
  clicked: 12,
  bounced: 3,
  complained: 0,
  unsubscribed: 1,
};
const robin: StaffActor = { kind: "STAFF", userId: "staff-robin", roles: ["marketing"] };

beforeEach(() => {
  vi.clearAllMocks();
  m.broadcasts = [];
  m.runUseCase.mockResolvedValue({ changed: true });
  m.getBroadcastResults.mockResolvedValue(new Map([["b_1", counts]]));
});

describe("the hourly step", () => {
  it("asks about the last 30 days from the earliest send, and records only what Resend answered", async () => {
    m.broadcasts = [
      { id: "c-1", resendBroadcastId: "b_1", since: at("2026-12-20T14:00:00Z") },
      { id: "c-2", resendBroadcastId: "b_2", since: at("2026-12-10T14:00:00Z") },
    ];
    expect(await refreshRecentResultsFlow(now)).toEqual({
      ok: true,
      counts: { campaigns: 2, updated: 1, failed: 0 },
    });
    expect(m.sentSince).toHaveBeenCalledWith(at("2026-11-23T15:00:00Z"));
    expect(m.getBroadcastResults).toHaveBeenCalledExactlyOnceWith(
      ["b_1", "b_2"],
      at("2026-12-10T14:00:00Z")
    );
    expect(m.runUseCase).toHaveBeenCalledExactlyOnceWith(
      "recordCampaignResults",
      { campaignId: "c-1", resendBroadcastId: "b_1", counts },
      { kind: "SYSTEM", reason: "campaign-results" },
      { now }
    );
  });

  it("doesn't take Resend's first answer, 0 of everything, for results", async () => {
    m.broadcasts = [
      { id: "c-1", resendBroadcastId: "b_1", since: now },
      { id: "c-2", resendBroadcastId: "b_2", since: now },
    ];
    const none = { ...counts, delivered: 0, opened: 0, clicked: 0, bounced: 0, unsubscribed: 0 };
    m.getBroadcastResults.mockResolvedValue(
      new Map([
        ["b_1", none],
        ["b_2", { ...none, bounced: 2 }], // every address was dead: that's an answer
      ])
    );
    expect((await refreshRecentResultsFlow(now)).counts).toMatchObject({ updated: 1 });
    expect(m.runUseCase.mock.calls.map(([, input]) => input.campaignId)).toEqual(["c-2"]);
  });

  it("asks nothing when nothing went out", async () => {
    expect(await refreshRecentResultsFlow(now)).toMatchObject({ ok: true });
    expect(m.getBroadcastResults).not.toHaveBeenCalled();
  });

  it("asks 100 at a time; one answer that fails is noted and changes nothing", async () => {
    m.broadcasts = Array.from({ length: 101 }, (_, i) => ({
      id: `c-${i}`,
      resendBroadcastId: `b_${i}`,
      since: now,
    }));
    m.getBroadcastResults.mockReset();
    m.getBroadcastResults
      .mockRejectedValueOnce(new Error("Resend reading results failed: outage"))
      .mockResolvedValueOnce(new Map([["b_100", counts]]));
    expect(await refreshRecentResultsFlow(now)).toEqual({
      ok: false,
      counts: { campaigns: 101, updated: 1, failed: 100 },
      notes: ["Resend reading results failed: outage"],
    });
  });
});

describe("opening a campaign that went out", () => {
  const refresh = (actor = robin) => refreshCampaignResultsFlow({ campaignId: "c-1", now }, actor);
  const sent = (over: Record<string, unknown> = {}) => ({
    id: "c-1",
    status: "SENT",
    resendBroadcastId: "b_1",
    scheduledAt: null,
    sentAt: at("2026-12-22T14:00:00Z"),
    results: null,
    ...over,
  });

  it("asks again when there are none, or they are over 15 minutes old", async () => {
    m.campaign = sent();
    expect(await refresh()).toEqual({ changed: true });
    m.campaign = sent({ results: { ...counts, at: at("2026-12-23T14:45:00Z") } });
    expect(await refresh()).toEqual({ changed: true });
    m.campaign = sent({ results: { ...counts, at: at("2026-12-23T14:46:00Z") } });
    expect(await refresh()).toEqual({ changed: false });
    expect(m.getBroadcastResults).toHaveBeenCalledTimes(2);
  });

  it("keeps the counts of one that went out over 30 days ago", async () => {
    const sentAt = at("2026-11-01T14:00:00Z");
    m.campaign = sent({ sentAt, results: { ...counts, at: at("2026-12-01T14:00:00Z") } });
    expect(await refresh()).toEqual({ changed: false });
    // One sent before results were kept still gets asked about, once.
    m.campaign = sent({ sentAt });
    expect(await refresh()).toEqual({ changed: true });
  });

  it("has nothing to ask for a draft, or a send Resend never confirmed", async () => {
    m.campaign = sent({ status: "DRAFT", sentAt: null });
    expect(await refresh()).toEqual({ changed: false });
    m.campaign = sent({ resendBroadcastId: null });
    expect(await refresh()).toEqual({ changed: false });
    expect(m.getBroadcastResults).not.toHaveBeenCalled();
  });

  it("is for whoever sends campaigns", async () => {
    await expect(refresh({ ...robin, roles: ["broker"] })).rejects.toBeInstanceOf(AccessDenied);
    m.campaign = null;
    await expect(refresh()).rejects.toMatchObject({ status: 404 });
  });
});
