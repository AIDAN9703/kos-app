import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { UserFacingError } from "@/shared/lib/errors";

/** The campaign flows against a fake Resend service and use-case runner. */
const m = vi.hoisted(() => {
  class ResendCallError extends Error {
    constructor(
      readonly statusCode: number | null,
      message: string
    ) {
      super(message);
    }
  }
  class BroadcastOutcomeUnknownError extends ResendCallError {}
  return {
    ResendCallError,
    BroadcastOutcomeUnknownError,
    createBroadcast: vi.fn(),
    sendTestEmail: vi.fn(),
    runUseCase: vi.fn(),
  };
});

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/features/app-settings/queries/policy.reads", () => ({
  getPolicy: async () => ({ mailingAddress: "1 Harbor Way, Miami FL" }),
}));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("./queries/campaigns.reads", () => ({
  getCampaign: async (_q: unknown, id: string) => ({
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
  }),
}));
vi.mock("./queries/contacts.reads", () => ({
  audienceSize: async () => 12,
  pendingCount: async () => 0,
}));
vi.mock("./domain/campaign-rules", () => ({
  campaignProblem: () => null,
  pendingProblem: () => null,
  scheduleProblem: () => null,
}));
vi.mock("./lib/campaign-email", () => ({
  renderCampaignEmail: () => ({ html: "<p>Hi</p>", text: "Hi" }),
}));
vi.mock("./resend-marketing.service", () => ({
  BroadcastOutcomeUnknownError: m.BroadcastOutcomeUnknownError,
  cancelBroadcast: vi.fn(),
  createBroadcast: m.createBroadcast,
  sendTestEmail: m.sendTestEmail,
}));
vi.mock("./use-cases", () => ({
  claimCampaignSend: "claimCampaignSend",
  recordCampaignBroadcast: "recordCampaignBroadcast",
  releaseCampaignSend: "releaseCampaignSend",
  unscheduleCampaign: "unscheduleCampaign",
}));

import { sendCampaignFlow, sendCampaignTestFlow } from "./campaigns.flow";

const admin: StaffActor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };
const CAMPAIGN = "00000000-0000-4000-8000-000000000001";
const ran = () => m.runUseCase.mock.calls.map(([useCase]) => useCase);

beforeEach(() => {
  vi.clearAllMocks();
  m.runUseCase.mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sendCampaignFlow", () => {
  it("claims the draft, then records the broadcast", async () => {
    m.createBroadcast.mockResolvedValue("b_1");
    expect(await sendCampaignFlow({ campaignId: CAMPAIGN, scheduledAt: null }, admin)).toEqual({
      recipients: 12,
      scheduled: false,
    });
    expect(ran()).toEqual(["claimCampaignSend", "recordCampaignBroadcast"]);
  });

  it("puts the campaign back to a draft when Resend refused it", async () => {
    m.createBroadcast.mockRejectedValue(new m.ResendCallError(422, "Invalid from"));
    await expect(
      sendCampaignFlow({ campaignId: CAMPAIGN, scheduledAt: null }, admin)
    ).rejects.toBeInstanceOf(m.ResendCallError);
    expect(ran()).toEqual(["claimCampaignSend", "releaseCampaignSend"]);
  });

  it("keeps the claim when Resend didn't answer, so a second click can't send it twice", async () => {
    m.createBroadcast.mockRejectedValue(new m.BroadcastOutcomeUnknownError(null, "No response"));
    const error = await sendCampaignFlow({ campaignId: CAMPAIGN, scheduledAt: null }, admin).catch(
      (e: unknown) => e
    );
    expect(error).toBeInstanceOf(UserFacingError);
    expect((error as Error).message).toMatch(/Check Broadcasts in Resend/);
    expect(ran()).toEqual(["claimCampaignSend"]);
  });
});

describe("sendCampaignTestFlow", () => {
  const test = (to: string) =>
    sendCampaignTestFlow({ campaignId: CAMPAIGN, to, firstName: "Luke" }, admin);

  it("sends anywhere in production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    await test("luke@example.com");
    expect(m.sendTestEmail).toHaveBeenCalledWith("luke@example.com", expect.anything());
  });

  it("outside production, sends only to the team alert inbox or a test address", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("ADMIN_ALERT_EMAIL", "team@kosyachts.com");
    await test("team@kosyachts.com");
    await test("delivered@resend.dev");
    await expect(test("someone@example.com")).rejects.toBeInstanceOf(UserFacingError);
    expect(m.sendTestEmail.mock.calls.map(([to]) => to)).toEqual([
      "team@kosyachts.com",
      "delivered@resend.dev",
    ]);
  });
});
