import { beforeEach, describe, expect, it, vi } from "vitest";

// The door is stood in: these are about what the team reads when an action ends.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/marketing/marketing.data", () => ({
  planCampaign: vi.fn(),
  sendCampaign: vi.fn(),
  sendCampaignTest: vi.fn(),
}));

import * as data from "@/features/marketing/marketing.data";
import {
  planCampaign,
  sendCampaign,
  sendCampaignTest,
} from "@/features/marketing/marketing.actions";
import { SEND_UNKNOWN } from "@/features/marketing/domain/campaign-words";
import { ConflictError } from "@/shared/lib/errors";

const ID = "6f1d2c3b-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const send = () => sendCampaign(ID, null, {} as Parameters<typeof sendCampaign>[2]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("what a campaign's actions say", () => {
  it("counts recipients, sent and scheduled", async () => {
    vi.mocked(data.sendCampaign).mockResolvedValueOnce({ recipients: 1204, scheduled: false });
    expect(await send()).toMatchObject({ message: "Sent to 1,204 recipients" });
    vi.mocked(data.sendCampaign).mockResolvedValueOnce({ recipients: 1, scheduled: true });
    expect(await send()).toMatchObject({ message: "Scheduled for 1 recipient" });
  });

  it("says to check a send nobody could confirm, and keeps a refusal's own words", async () => {
    vi.mocked(data.sendCampaign).mockRejectedValueOnce(new Error("connection reset"));
    expect(await send()).toEqual({ success: false, error: SEND_UNKNOWN });
    vi.mocked(data.sendCampaign).mockRejectedValueOnce(new ConflictError("Already sent."));
    expect(await send()).toEqual({ success: false, error: "Already sent." });
  });

  it("names the test email and the date in what it did", async () => {
    expect(await sendCampaignTest(ID, "robin@example.com")).toMatchObject({
      message: "Test email sent to robin@example.com",
    });
    expect(await planCampaign({ campaignId: ID, day: "2026-12-31" })).toMatchObject({
      message: "Date saved",
    });
    expect(await planCampaign({ campaignId: ID, day: null })).toMatchObject({
      message: "Date removed",
    });
  });
});
