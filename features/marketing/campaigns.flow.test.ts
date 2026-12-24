import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { ConflictError, UserFacingError } from "@/shared/lib/errors";

/** The campaign flows against a fake Resend service and use-case runner. */
const m = vi.hoisted(() => {
  class ResendCallError extends Error {
    constructor(
      readonly statusCode: number | null,
      message: string
    ) {
      super(message);
    }
    get retryable() {
      return this.statusCode === null || this.statusCode === 429 || this.statusCode >= 500;
    }
    get planFull() {
      return this.statusCode === 403 && this.message.includes("plan");
    }
  }
  class BroadcastOutcomeUnknownError extends ResendCallError {}
  return {
    ResendCallError,
    BroadcastOutcomeUnknownError,
    createBroadcast: vi.fn(),
    cancelBroadcast: vi.fn(),
    getBroadcastState: vi.fn(),
    reachedAnyone: vi.fn(),
    sendTestEmail: vi.fn(),
    runUseCase: vi.fn(),
    audienceSizes: vi.fn(),
    countTextable: vi.fn(),
    offerTextsAvailable: vi.fn(),
    campaignsToFollow: vi.fn(),
    email: vi.fn(),
    campaign: {} as Record<string, unknown>,
    /** The campaign as it's read: a draft, with `campaign` over it. */
    read: (id: string): Record<string, unknown> => ({
      id,
      name: "Fall",
      subject: "Fall on the water",
      previewText: "",
      heading: "Fall",
      body: "Hi",
      imageUrl: null,
      buttonLabel: null,
      buttonUrl: null,
      audience: "ALL",
      status: "DRAFT",
      resendBroadcastId: null,
      scheduledAt: null,
      offerId: null,
      offer: null,
      textBody: "",
      ...m.campaign,
    }),
  };
});

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/features/app-settings/queries/policy.reads", () => ({
  getPolicy: async () => ({ mailingAddress: "1 Harbor Way, Miami FL" }),
}));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("./queries/campaigns.reads", () => ({
  getCampaign: async (_q: unknown, id: string) => m.read(id),
  campaignsToFollow: m.campaignsToFollow,
}));
vi.mock("./queries/campaign-texts.reads", () => ({ countTextable: m.countTextable }));
vi.mock("./campaign-texts.flow", () => ({ offerTextsAvailable: m.offerTextsAvailable }));
vi.mock("./queries/contacts.reads", () => ({
  audienceSizes: m.audienceSizes,
  pendingCount: async () => 0,
}));
vi.mock("./queries/welcome.reads", () => ({
  getWelcomeSettings: async () => ({ offerId: null, mailingAddress: "1 Harbor Way, Miami FL" }),
}));
vi.mock("./domain/campaign-rules", () => ({
  campaignProblem: () => null,
  contentProblem: (c: { subject: string }) => (c.subject.trim() ? null : "Enter a subject line."),
  emptyAudienceProblem: (testOnly: boolean) => (testOnly ? "No test addresses" : "Nobody"),
  NOT_SYNCED: "Nobody is synced",
  pendingProblem: () => null,
  reachable: (size: { all: number; ready: number }, goesAt: Date | null) =>
    goesAt ? size.all : size.ready,
  scheduleProblem: () => null,
}));
vi.mock("./lib/campaign-email", () => ({
  renderCampaignEmail: m.email,
}));
vi.mock("./resend-marketing.service", () => ({
  BroadcastOutcomeUnknownError: m.BroadcastOutcomeUnknownError,
  ResendCallError: m.ResendCallError,
  cancelBroadcast: m.cancelBroadcast,
  createBroadcast: m.createBroadcast,
  getBroadcastState: m.getBroadcastState,
  reachedAnyone: m.reachedAnyone,
  sendTestEmail: m.sendTestEmail,
}));
vi.mock("./use-cases", () => ({
  claimCampaignSend: "claimCampaignSend",
  recordCampaignBroadcast: "recordCampaignBroadcast",
  recordFailedSend: "recordFailedSend",
  recordScheduledOutcome: "recordScheduledOutcome",
  releaseCampaignSend: "releaseCampaignSend",
  unscheduleCampaign: "unscheduleCampaign",
}));

import {
  cancelScheduledCampaignFlow,
  followCampaignsFlow,
  sendCampaignFlow,
  sendCampaignTestFlow,
  sendWelcomeTestFlow,
} from "./campaigns.flow";
import { CHANGED_SINCE, reviewOf } from "./domain/campaign-review";
import { WELCOME_BUTTON, WELCOME_WORDS } from "./domain/welcome-email";
import type { Campaign } from "./marketing.types";

const admin: StaffActor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };
const CAMPAIGN = "00000000-0000-4000-8000-000000000001";
/** Sends the campaign as it's saved, or from a page that showed it with `seen` over it. */
const send = (seen: Partial<Campaign> = {}) => {
  const read = { ...(m.read(CAMPAIGN) as unknown as Campaign), ...seen };
  const reviewed = reviewOf(read, new Date());
  return sendCampaignFlow({ campaignId: CAMPAIGN, scheduledAt: null, reviewed }, admin);
};
const ran = () => m.runUseCase.mock.calls.map(([useCase]) => useCase);

beforeEach(() => {
  vi.clearAllMocks();
  m.campaign = {};
  m.email.mockReturnValue({ html: "<p>Hi</p>", text: "Hi" });
  m.runUseCase.mockImplementation(async (useCase: string, input: { campaignId: string }) =>
    useCase === "claimCampaignSend" ? m.read(input.campaignId) : undefined
  );
  m.audienceSizes.mockResolvedValue({ all: 12, ready: 12, lists: [] });
  m.countTextable.mockResolvedValue(7);
  m.offerTextsAvailable.mockReturnValue(true);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sendCampaignFlow", () => {
  it("claims the draft, then records the broadcast", async () => {
    m.createBroadcast.mockResolvedValue("b_1");
    expect(await send()).toEqual({
      recipients: 12,
      scheduled: false,
    });
    expect(ran()).toEqual(["claimCampaignSend", "recordCampaignBroadcast"]);
    expect(m.runUseCase).toHaveBeenLastCalledWith(
      "recordCampaignBroadcast",
      { campaignId: CAMPAIGN, resendBroadcastId: "b_1" },
      admin
    );
  });

  it("refuses a campaign that isn't what the sender saw, before anything is counted", async () => {
    const holiday = { code: "HOLIDAY", gives: "10% off the charter", endsAt: null };
    m.campaign = { offerId: "offer-1", offer: holiday };
    for (const seen of [
      { audience: "import:Boat show" },
      { subject: "Older words" },
      { offerId: null, offer: null },
      // The same offer, when it gave something else.
      { offer: { ...holiday, gives: "20% off the charter" } as Campaign["offer"] },
    ]) {
      const refused = await send(seen).catch((e: unknown) => e);
      expect(refused).toBeInstanceOf(ConflictError);
      expect((refused as Error).message).toBe(CHANGED_SINCE);
    }
    expect(m.audienceSizes).not.toHaveBeenCalled();
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("claims it with how many its text reaches, nobody included", async () => {
    m.createBroadcast.mockResolvedValue("b_1");
    m.campaign = { textBody: "Boats are open this weekend.", audience: "booking" };
    for (const phones of [7, 0]) {
      m.countTextable.mockResolvedValue(phones);
      await send();
      expect(m.countTextable).toHaveBeenLastCalledWith({ name: "db" }, "booking");
      expect(m.runUseCase).toHaveBeenCalledWith(
        "claimCampaignSend",
        expect.objectContaining({ recipientCount: 12, textRecipientCount: phones }),
        admin,
        expect.anything()
      );
      m.runUseCase.mockClear();
    }
  });

  it("stops the campaign when its text can't go, before anything is claimed", async () => {
    m.campaign = { textBody: "Book at https://example.com" };
    await expect(send()).rejects.toThrow("Remove https://example.com.");
    m.campaign = { textBody: "Boats are open this weekend." };
    m.offerTextsAvailable.mockReturnValue(false);
    await expect(send()).rejects.toThrow("SMS isn't connected yet. Remove the SMS.");
    expect(m.countTextable).not.toHaveBeenCalled();
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("puts the campaign back to a draft when Resend refused it", async () => {
    m.createBroadcast.mockRejectedValue(new m.ResendCallError(422, "Invalid from"));
    await expect(send()).rejects.toThrow("Resend, the email service, rejected this campaign.");
    expect(ran()).toEqual(["claimCampaignSend", "releaseCampaignSend"]);
  });

  it("says to upgrade the plan when Resend refused it for that", async () => {
    m.createBroadcast.mockRejectedValue(
      new m.ResendCallError(403, "Your team has more contacts than your plan's limit.")
    );
    await expect(send()).rejects.toThrow("Upgrade the plan in Resend, then try again.");
    expect(ran()).toEqual(["claimCampaignSend", "releaseCampaignSend"]);
  });

  it("counts only the people Resend has when it goes now, everyone when it's scheduled", async () => {
    m.audienceSizes.mockResolvedValue({ all: 12, ready: 9, lists: [] });
    m.createBroadcast.mockResolvedValue("b_1");
    expect(await send()).toEqual({ recipients: 9, scheduled: false });
    const reviewed = reviewOf(m.read(CAMPAIGN) as unknown as Campaign, new Date());
    const scheduledAt = new Date(Date.now() + 3_600_000);
    expect(await sendCampaignFlow({ campaignId: CAMPAIGN, scheduledAt, reviewed }, admin)).toEqual({
      recipients: 12,
      scheduled: true,
    });
  });

  it("refuses to send now while Resend has nobody in the audience", async () => {
    m.audienceSizes.mockResolvedValue({ all: 12, ready: 0, lists: [] });
    await expect(send()).rejects.toThrow("Nobody is synced");
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("keeps the claim when Resend didn't answer, and still logs who pressed Send", async () => {
    m.createBroadcast.mockRejectedValue(new m.BroadcastOutcomeUnknownError(null, "No response"));
    const error = await send().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UserFacingError);
    expect((error as Error).message).toMatch(/Check Broadcasts in Resend/);
    expect(ran()).toEqual(["claimCampaignSend", "recordCampaignBroadcast"]);
    expect(m.runUseCase).toHaveBeenLastCalledWith(
      "recordCampaignBroadcast",
      { campaignId: CAMPAIGN, resendBroadcastId: null },
      admin
    );
  });

  it("says Resend didn't answer even if logging it fails", async () => {
    m.createBroadcast.mockRejectedValue(new m.BroadcastOutcomeUnknownError(null, "No response"));
    m.runUseCase
      .mockResolvedValueOnce(m.read(CAMPAIGN))
      .mockRejectedValueOnce(new Error("database is down"));
    await expect(send()).rejects.toThrow(/Check Broadcasts in Resend/);
  });

  it("counts everyone subscribed in production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    m.createBroadcast.mockResolvedValue("b_1");
    await send();
    expect(m.audienceSizes).toHaveBeenCalledWith({ name: "db" }, false, "ALL");
  });

  it("outside production counts only the test addresses that really get it", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    m.audienceSizes.mockResolvedValue({ all: 2, ready: 2, lists: [] });
    m.createBroadcast.mockResolvedValue("b_1");
    expect(await send()).toEqual({
      recipients: 2,
      scheduled: false,
    });
    expect(m.audienceSizes).toHaveBeenCalledWith({ name: "db" }, true, "ALL");
    expect(m.runUseCase).toHaveBeenCalledWith(
      "claimCampaignSend",
      expect.objectContaining({ recipientCount: 2, textRecipientCount: null }),
      admin,
      expect.anything()
    );
  });

  it("refuses a list nobody would get, saying why off the live site", async () => {
    m.audienceSizes.mockResolvedValue({ all: 0, ready: 0, lists: [] });
    vi.stubEnv("VERCEL_ENV", "preview");
    await expect(send()).rejects.toThrow("No test addresses");
    vi.stubEnv("VERCEL_ENV", "production");
    await expect(send()).rejects.toThrow("Nobody");
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("names an unnamed campaign in Resend by its subject", async () => {
    m.campaign = { name: "" };
    m.createBroadcast.mockResolvedValue("b_1");
    await send();
    expect(m.createBroadcast).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Fall on the water" })
    );
  });
});

describe("a campaign with an offer", () => {
  const offer = {
    code: "HOLIDAY",
    gives: "10% off the charter",
    endsAt: new Date("2027-01-05T04:59:59.999Z"),
  };

  it("sends what the claim returned, the code and its last day in it", async () => {
    m.campaign = { subject: "Old words" };
    m.runUseCase.mockResolvedValueOnce({ ...m.read(CAMPAIGN), subject: "New words", offer });
    m.createBroadcast.mockResolvedValue("b_1");
    await send();
    expect(m.email.mock.lastCall?.[0]).toMatchObject({
      offer: { code: "HOLIDAY", gives: "10% off the charter", bookBy: "Mon, Jan 4" },
    });
    expect(m.createBroadcast).toHaveBeenCalledWith(
      expect.objectContaining({ subject: "New words" })
    );
  });

  it("asks Resend for nothing when the claim refuses the code", async () => {
    m.runUseCase.mockRejectedValueOnce(new UserFacingError("HOLIDAY is deactivated."));
    await expect(send()).rejects.toThrow("HOLIDAY is deactivated.");
    expect(m.createBroadcast).not.toHaveBeenCalled();
    expect(ran()).toEqual(["claimCampaignSend"]);
  });
});

describe("sendCampaignTestFlow", () => {
  const test = (to: string) =>
    sendCampaignTestFlow({ campaignId: CAMPAIGN, to, firstName: "Robin" }, admin);

  it("sends anywhere in production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    await test("robin@example.com");
    expect(m.sendTestEmail).toHaveBeenCalledWith("robin@example.com", expect.anything());
  });

  it("outside production, sends only to the team alert inbox or a test address", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("ADMIN_ALERT_EMAIL", "team@example.com");
    await test("team@example.com");
    await test("delivered@resend.dev");
    await expect(test("someone@example.com")).rejects.toThrow(
      "Test emails from this test site can only be sent to the team alert inbox or an @resend.dev address."
    );
    expect(m.sendTestEmail.mock.calls.map(([to]) => to)).toEqual([
      "team@example.com",
      "delivered@resend.dev",
    ]);
  });

  it("asks for a subject line in the editor's words", async () => {
    m.campaign = { subject: " " };
    await expect(test("delivered@resend.dev")).rejects.toThrow("Enter a subject line.");
    expect(m.sendTestEmail).not.toHaveBeenCalled();
  });

  it("doesn't take a production build on a laptop for the live site", async () => {
    vi.stubEnv("VERCEL_ENV", undefined);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ADMIN_ALERT_EMAIL", "team@example.com");
    vi.stubEnv("ALLOW_REAL_EMAIL", "1");
    await expect(test("someone@example.com")).rejects.toBeInstanceOf(UserFacingError);
    expect(m.sendTestEmail).not.toHaveBeenCalled();
    await test("delivered@resend.dev");
    expect(m.sendTestEmail).toHaveBeenCalledTimes(1);
  });
});

describe("sendWelcomeTestFlow", () => {
  const test = (words = WELCOME_WORDS, to = "delivered@resend.dev") =>
    sendWelcomeTestFlow({ words, to, firstName: "Robin" }, admin);

  it("sends the words it's given, with the button they'd go out with", async () => {
    await test({ ...WELCOME_WORDS, subject: "Welcome aboard" });
    expect(m.sendTestEmail).toHaveBeenCalledWith(
      "delivered@resend.dev",
      expect.objectContaining({ subject: "Welcome aboard" })
    );
    expect(m.email).toHaveBeenCalledWith(
      expect.objectContaining({ buttonLabel: WELCOME_BUTTON.label, offer: null }),
      { kind: "sample", mailingAddress: "1 Harbor Way, Miami FL", firstName: "Robin" }
    );
  });

  it("sends nothing blank, and off the live site nothing to a real address", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    await expect(test({ ...WELCOME_WORDS, subject: " " })).rejects.toThrow("Enter a subject line.");
    await expect(test(WELCOME_WORDS, "someone@example.com")).rejects.toThrow(/test site/);
    expect(m.sendTestEmail).not.toHaveBeenCalled();
  });

  it("is Marketing's, admins' and super admins'", async () => {
    const ops: StaffActor = { kind: "STAFF", userId: "ops-1", roles: ["ops"] };
    await expect(
      sendWelcomeTestFlow({ words: WELCOME_WORDS, to: "delivered@resend.dev", firstName: "" }, ops)
    ).rejects.toThrow();
  });
});

describe("cancelScheduledCampaignFlow", () => {
  const cancel = () => cancelScheduledCampaignFlow({ campaignId: CAMPAIGN }, admin);
  const scheduled = { status: "SCHEDULED", resendBroadcastId: "b_1" };

  it("deletes the broadcast, then makes the campaign a draft again", async () => {
    m.campaign = { ...scheduled, scheduledAt: new Date("2026-12-23T14:00:00Z") };
    m.cancelBroadcast.mockResolvedValue("cancelled");
    await cancel();
    expect(m.cancelBroadcast).toHaveBeenCalledWith("b_1");
    expect(m.runUseCase).toHaveBeenCalledWith(
      "unscheduleCampaign",
      { campaignId: CAMPAIGN, resendBroadcastId: "b_1" },
      admin
    );
  });

  it("lets Resend decide when the time has passed", async () => {
    m.campaign = { ...scheduled, scheduledAt: new Date("2020-01-01T00:00:00Z") };
    m.cancelBroadcast.mockResolvedValue("cancelled");
    await cancel();
    expect(ran()).toEqual(["unscheduleCampaign"]);
  });

  it("refuses, and leaves the campaign as it is, when Resend has sent or is sending it", async () => {
    m.campaign = scheduled;
    m.cancelBroadcast.mockResolvedValueOnce("sent");
    await expect(cancel()).rejects.toThrow(
      "This campaign has already been sent and can't be cancelled."
    );
    m.cancelBroadcast.mockResolvedValueOnce("queued");
    const queued = await cancel().catch((e: unknown) => e);
    expect(queued).toBeInstanceOf(ConflictError);
    expect((queued as Error).message).toBe(
      "This campaign is already sending and can't be cancelled."
    );
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("leaves a campaign the live site scheduled to the live site", async () => {
    m.campaign = scheduled;
    m.cancelBroadcast.mockResolvedValue("not_ours");
    const refused = await cancel().catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ConflictError);
    expect((refused as Error).message).toBe(
      "This campaign was scheduled on the live site. Cancel it there."
    );
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("refuses a campaign that isn't scheduled, without asking Resend", async () => {
    await expect(cancel()).rejects.toThrow("Only a scheduled campaign can be cancelled.");
    // Resend never answered the Schedule: no broadcast to cancel, and the page's own words.
    m.campaign = { status: "SCHEDULED", resendBroadcastId: null };
    const unconfirmed = await cancel().catch((e: unknown) => e);
    expect(unconfirmed).toBeInstanceOf(ConflictError);
    expect((unconfirmed as Error).message).toMatch(
      /^Resend, the email service, never confirmed this schedule\. Check Broadcasts in Resend/
    );
    expect(m.cancelBroadcast).not.toHaveBeenCalled();
  });

  it("passes a Resend failure on, and changes nothing", async () => {
    m.campaign = scheduled;
    m.cancelBroadcast.mockRejectedValue(new m.ResendCallError(429, "Too many requests"));
    await expect(cancel()).rejects.toBeInstanceOf(m.ResendCallError);
    expect(m.runUseCase).not.toHaveBeenCalled();
  });
});

describe("followCampaignsFlow", () => {
  const now = new Date("2026-12-22T15:00:00.000Z");
  const due = (id: string, status: "SCHEDULED" | "SENT" = "SCHEDULED") => ({
    id,
    status,
    resendBroadcastId: `b_${id}`,
    due: new Date("2026-12-22T14:00:00.000Z"),
  });

  beforeEach(() => {
    m.runUseCase.mockResolvedValue({ changed: true });
    m.reachedAnyone.mockResolvedValue(false);
  });

  it("follows what Resend says about each scheduled campaign whose time has passed", async () => {
    m.campaignsToFollow.mockResolvedValue([
      due("sent"),
      due("canceled"),
      due("draft"),
      due("gone"),
      due("queued"),
      due("scheduled"),
    ]);
    m.getBroadcastState.mockImplementation(async (id: string) => {
      if (id === "b_sent") return { status: "sent", sentAt: new Date("2026-12-22T14:01:00Z") };
      if (id === "b_gone") return null;
      return { status: id.slice(2), sentAt: null };
    });
    const result = await followCampaignsFlow(now);
    expect(m.campaignsToFollow).toHaveBeenCalledWith({ name: "db" }, now, 50);
    expect(m.runUseCase.mock.calls.map(([, input]) => [input.campaignId, input.outcome])).toEqual([
      ["sent", "SENT"],
      ["canceled", "DRAFT"],
      ["draft", "DRAFT"],
      ["gone", "DRAFT"],
    ]);
    expect(m.runUseCase).toHaveBeenCalledWith(
      "recordScheduledOutcome",
      {
        campaignId: "sent",
        resendBroadcastId: "b_sent",
        outcome: "SENT",
        sentAt: new Date("2026-12-22T14:01:00Z"),
      },
      { kind: "SYSTEM", reason: "campaign-status" },
      { now }
    );
    expect(result).toEqual({
      ok: true,
      counts: { checked: 6, sent: 1, backToDraft: 3, notSent: 0, waiting: 2, failed: 0 },
    });
  });

  it("leaves a campaign Resend calls a draft scheduled until an hour past its time", async () => {
    m.campaignsToFollow.mockResolvedValue([
      { ...due("a"), due: new Date("2026-12-22T14:30:00.000Z") },
    ]);
    m.getBroadcastState.mockResolvedValue({ status: "draft", sentAt: null });
    const result = await followCampaignsFlow(now);
    expect(m.runUseCase).not.toHaveBeenCalled();
    expect(result.counts).toMatchObject({ checked: 1, waiting: 1, backToDraft: 0 });
  });

  it("uses the scheduled time when Resend gives no sent time", async () => {
    m.campaignsToFollow.mockResolvedValue([due("a")]);
    m.getBroadcastState.mockResolvedValue({ status: "sent", sentAt: null });
    await followCampaignsFlow(now);
    expect(m.runUseCase.mock.calls[0][1]).toMatchObject({
      sentAt: new Date("2026-12-22T14:00:00.000Z"),
    });
  });

  it("makes a campaign Resend failed a draft again, and reports it", async () => {
    m.campaignsToFollow.mockResolvedValue([due("a"), due("b", "SENT")]);
    m.getBroadcastState.mockResolvedValue({ status: "failed", sentAt: null });
    const result = await followCampaignsFlow(now);
    expect(m.runUseCase.mock.calls.map(([useCase, input]) => [useCase, input])).toEqual(
      ["a", "b"].map((id) => [
        "recordFailedSend",
        { campaignId: id, resendBroadcastId: `b_${id}`, due: due(id).due },
      ])
    );
    expect(result.ok).toBe(false);
    expect(result.counts).toMatchObject({ checked: 2, notSent: 2, failed: 0 });
    expect(result.notes).toEqual([
      "Campaign a: Resend didn't send it. It's a draft again.",
      "Campaign b: Resend didn't send it. It's a draft again.",
    ]);
  });

  it("never makes a draft of one that reached someone before it stopped", async () => {
    m.campaignsToFollow.mockResolvedValue([due("a"), due("b"), due("c", "SENT")]);
    m.getBroadcastState.mockImplementation(async (id: string) => ({
      status: id === "b_b" ? "canceled" : "failed",
      sentAt: null,
    }));
    m.reachedAnyone.mockResolvedValue(true);
    const result = await followCampaignsFlow(now);
    expect(m.reachedAnyone.mock.calls).toEqual([
      ["b_a", due("a").due],
      ["b_b", due("b").due],
      ["b_c", due("c").due],
    ]);
    expect(
      m.runUseCase.mock.calls.map(([useCase, input]) => [useCase, input.campaignId, input.outcome])
    ).toEqual([
      ["recordScheduledOutcome", "a", "SENT"],
      ["recordScheduledOutcome", "b", "SENT"],
    ]);
    expect(result).toMatchObject({ ok: true, counts: { checked: 3, sent: 2, notSent: 0 } });
  });

  it("changes nothing on Resend's failed until it can say who got it", async () => {
    m.campaignsToFollow.mockResolvedValue([due("a")]);
    m.getBroadcastState.mockResolvedValue({ status: "failed", sentAt: null });
    m.reachedAnyone.mockRejectedValue(new m.ResendCallError(500, "Down"));
    expect((await followCampaignsFlow(now)).ok).toBe(false);
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("leaves a campaign already sent as it is, whatever else Resend says", async () => {
    m.campaignsToFollow.mockResolvedValue([due("a", "SENT"), due("b", "SENT"), due("c", "SENT")]);
    m.getBroadcastState
      .mockResolvedValueOnce({ status: "sent", sentAt: now })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ status: "queued", sentAt: null });
    const result = await followCampaignsFlow(now);
    expect(m.runUseCase).not.toHaveBeenCalled();
    expect(m.reachedAnyone).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: true, counts: { checked: 3, waiting: 0, sent: 0 } });
  });

  it("doesn't count a campaign changed meanwhile", async () => {
    m.campaignsToFollow.mockResolvedValue([due("a")]);
    m.getBroadcastState.mockResolvedValue({ status: "sent", sentAt: null });
    m.runUseCase.mockResolvedValue({ changed: false });
    expect((await followCampaignsFlow(now)).counts).toMatchObject({ sent: 0 });
  });

  it("notes a refusal and carries on; stops quietly at a rate limit", async () => {
    m.campaignsToFollow.mockResolvedValue([due("a"), due("b"), due("c"), due("d")]);
    m.getBroadcastState
      .mockRejectedValueOnce(new m.ResendCallError(403, "Restricted API key"))
      .mockResolvedValueOnce({ status: "sent", sentAt: null })
      .mockRejectedValueOnce(new m.ResendCallError(429, "Too many requests"));
    const result = await followCampaignsFlow(now);
    expect(m.getBroadcastState).toHaveBeenCalledTimes(3);
    expect(result.ok).toBe(false);
    expect(result.counts).toEqual({
      checked: 1,
      sent: 1,
      backToDraft: 0,
      notSent: 0,
      waiting: 0,
      failed: 2,
    });
    expect(result.notes).toEqual([
      "Campaign a: Restricted API key",
      "Stopped checking campaigns: Too many requests. The next run carries on.",
    ]);
  });

  it("does nothing when nothing is due", async () => {
    m.campaignsToFollow.mockResolvedValue([]);
    expect(await followCampaignsFlow(now)).toEqual({
      ok: true,
      counts: { checked: 0, sent: 0, backToDraft: 0, notSent: 0, waiting: 0, failed: 0 },
    });
    expect(m.getBroadcastState).not.toHaveBeenCalled();
  });
});
