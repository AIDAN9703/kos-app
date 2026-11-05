import { describe, expect, it } from "vitest";
import type { TripStage } from "@/shared/domain/values";
import { nextOrLatestTrip } from "./clients";

const now = new Date("2026-11-05T12:00:00Z");
const trip = (tripId: string, stage: TripStage, startsAt: string | null) => ({
  tripId,
  stage,
  startsAt: startsAt === null ? null : new Date(startsAt),
});

describe("nextOrLatestTrip (a broker's Clients row)", () => {
  it("picks the soonest open trip still to come", () => {
    const picked = nextOrLatestTrip(
      [
        trip("later", "QUOTED", "2026-12-20T14:00:00Z"),
        trip("soon", "RESERVED", "2026-11-20T14:00:00Z"),
        trip("past", "COMPLETED", "2026-10-01T14:00:00Z"),
        trip("lost", "LOST", "2026-11-10T14:00:00Z"),
      ],
      now
    );
    expect(picked?.tripId).toBe("soon");
  });

  it("else the one that starts last, and null with none", () => {
    const picked = nextOrLatestTrip(
      [
        trip("older", "COMPLETED", "2026-09-01T14:00:00Z"),
        trip("lost", "LOST", "2026-12-01T14:00:00Z"),
        trip("no boat", "REQUESTED", null),
      ],
      now
    );
    expect(picked?.tripId).toBe("lost");
    expect(nextOrLatestTrip([], now)).toBeNull();
  });
});
