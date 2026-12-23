import { describe, expect, it } from "vitest";
import type { CampaignListItem } from "@/features/marketing/marketing.types";
import { campaignsIn } from "./campaign-list";

const at = (day: number) => new Date(Date.UTC(2026, 11, day, 15));

const campaign = (id: string, c: Partial<CampaignListItem>): CampaignListItem => ({
  id,
  name: id,
  subject: "",
  audience: "ALL",
  status: "DRAFT",
  imageUrl: null,
  offerCode: null,
  plannedFor: null,
  scheduledAt: null,
  sentAt: null,
  failedSend: null,
  recipientCount: null,
  resendBroadcastId: null,
  results: null,
  updatedAt: at(1),
  ...c,
});

const campaigns = [
  campaign("sent first", { status: "SENT", sentAt: at(3), updatedAt: at(22) }),
  campaign("old draft", { updatedAt: at(2) }),
  campaign("goes later", { status: "SCHEDULED", scheduledAt: at(30) }),
  campaign("sent last", { status: "SENT", sentAt: at(20) }),
  campaign("new draft", { updatedAt: at(21) }),
  campaign("goes next", { status: "SCHEDULED", scheduledAt: at(28) }),
];

const ids = (view: Parameters<typeof campaignsIn>[1]) =>
  campaignsIn(campaigns, view).map((c) => c.id);

describe("campaignsIn", () => {
  it("puts what goes next on top, then the drafts, then the last ones sent", () => {
    expect(ids(null)).toEqual([
      "goes next",
      "goes later",
      "new draft",
      "old draft",
      "sent last",
      "sent first",
    ]);
  });

  it("shows one status at a time", () => {
    expect(ids("drafts")).toEqual(["new draft", "old draft"]);
    expect(ids("scheduled")).toEqual(["goes next", "goes later"]);
    expect(ids("sent")).toEqual(["sent last", "sent first"]);
  });
});
