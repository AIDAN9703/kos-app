import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import type { Ctx } from "@/shared/lib/use-case";

const m = vi.hoisted(() => ({
  lockBoat: vi.fn(),
  logEvent: vi.fn(),
  alertTeam: vi.fn(),
  getListingPlace: vi.fn(),
  markListingSubmitted: vi.fn(),
}));
vi.mock("@/features/boats/queries/boat-rates.writes", () => ({ lockBoat: m.lockBoat }));
vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: m.alertTeam }));
vi.mock("../queries/listing.reads", () => ({ getListingPlace: m.getListingPlace }));
vi.mock("../queries/listing.writes", () => ({ markListingSubmitted: m.markListingSubmitted }));

const { submitListing } = await import("./submit-listing");

/** Sends the listing, and returns the notice the team gets once it's saved. */
async function noticeFor(place: { locationLabel: string; regionName: string | null }) {
  m.getListingPlace.mockResolvedValue(place);
  const after: (() => unknown)[] = [];
  const actor = { kind: "OWNER", userId: "u1", ownerAccountId: "o1", role: "OWNER" } as Actor;
  const ctx: Ctx = {
    tx: {} as Tx,
    actor,
    now: new Date("2026-12-25T15:00:00Z"),
    after: (run) => void after.push(run),
  };
  await submitListing(ctx, { boatId: "b1" });
  await Promise.all(after.map((run) => run()));
  return m.alertTeam.mock.calls[0][0];
}

beforeEach(() => {
  vi.resetAllMocks();
  m.lockBoat.mockResolvedValue({
    id: "b1",
    name: "Sea Ray",
    ownerAccountId: "o1",
    listingStatus: "DRAFT",
  });
  m.markListingSubmitted.mockResolvedValue(true);
  m.logEvent.mockResolvedValue("event-1");
});

describe("submitListing's notice to the team", () => {
  it("names the place and the region", async () => {
    const notice = await noticeFor({ locationLabel: "Marina Uno", regionName: "Miami" });
    expect(notice.lines).toEqual([
      { label: "Boat", value: "Sea Ray" },
      { label: "Leaves from", value: "Marina Uno" },
      { label: "Region", value: "Miami" },
    ]);
    expect(notice.note).toMatch(/^Check the details, set the margin/);
  });

  it("says plainly when it's another location, and what the boat needs", async () => {
    const notice = await noticeFor({ locationLabel: "Marina Dos", regionName: null });
    expect(notice.lines).toContainEqual({ label: "Leaves from", value: "Marina Dos" });
    expect(notice.lines).toContainEqual({
      label: "Region",
      value: "Another location (not one of KOS's regions)",
    });
    expect(notice.note).toContain("It needs a region before it can go live");
  });
});
