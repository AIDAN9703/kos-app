import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { RegionChoice } from "@/features/settings/settings.types";
import { getInquiryPage } from "../inquiries.data";
import { LeadFaceScreen } from "./LeadFaceScreen";

/** What a lead asked for, with its region named from the region table. */

const REGIONS: RegionChoice[] = [
  {
    id: "dominican-republic",
    name: "Dominican Republic",
    timezone: "America/Santo_Domingo",
    isActive: false,
    seasonFrom: null,
    seasonTo: null,
  },
];
vi.mock("@/features/settings/regions.data", () => ({ getRegionChoices: async () => REGIONS }));
vi.mock("../inquiries.data", () => ({ getInquiryPage: vi.fn() }));
vi.mock("@/features/trips/trips-board.data", () => ({ getAssignChoices: vi.fn() }));
vi.mock("@/features/pipeline/components/ReplyBox", () => ({ ReplyBox: () => null }));
vi.mock("./ActivityTimeline", () => ({ ActivityTimeline: () => null }));
vi.mock("./LeadHeader", () => ({ LeadHeader: () => null }));
vi.mock("./LeadFreeBoats", () => ({ LeadFreeBoats: () => null }));

async function screen(regionId: string | null): Promise<string> {
  vi.mocked(getInquiryPage).mockResolvedValue({
    id: "i1",
    source: "WEBSITE",
    websiteForm: null,
    status: "NEW",
    regionId,
    convertedTripId: null,
    firstRepliedAt: null,
    preferredDate: null,
    preferredTimeOfDay: null,
    durationDays: null,
    durationHours: null,
    guestCount: 8,
    budgetCents: null,
    boatName: null,
    occasion: null,
    destination: null,
    message: null,
    canAssign: false,
    canEdit: false,
    canBuild: false,
    createdAt: new Date(),
    timeline: [],
  } as never);
  return renderToStaticMarkup(await LeadFaceScreen({ portal: "broker", inquiryId: "i1" }));
}

const notSaid = (html: string) => /Not said: ([^<]*)/.exec(html)?.[1].split(", ");

describe("a lead's region", () => {
  it("shows by its name, whichever region it is and even when it's off", async () => {
    const html = await screen("dominican-republic");
    expect(html).toContain("Dominican Republic");
    expect(notSaid(html)).not.toContain("region");
  });

  it("is among what they didn't say only when there is none", async () => {
    expect(notSaid(await screen(null))).toContain("region");
    expect(notSaid(await screen("atlantis"))).not.toContain("region");
  });
});
