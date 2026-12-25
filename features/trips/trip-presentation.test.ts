import { describe, expect, it } from "vitest";
import { BOOKING_SOURCES, TRIP_STAGES } from "@/shared/domain/values";
import { formatBoatWhen, sourceChoices, STAGE_LABELS } from "./trip-presentation";

const MIAMI = "America/New_York";

describe("formatBoatWhen", () => {
  it("words a trip within one local day", () => {
    // 10:00–14:00 in Miami (EDT, UTC−4).
    expect(
      formatBoatWhen(new Date("2026-10-24T14:00:00Z"), new Date("2026-10-24T18:00:00Z"), MIAMI)
    ).toBe("Sat, Oct 24 · 10:00 AM – 2:00 PM");
  });

  it("uses the region's day, not UTC's", () => {
    // 20:00–23:30 local is already the next day in UTC.
    expect(
      formatBoatWhen(new Date("2026-10-25T00:00:00Z"), new Date("2026-10-25T03:30:00Z"), MIAMI)
    ).toBe("Sat, Oct 24 · 8:00 PM – 11:30 PM");
  });

  it("ends at midnight without a second date", () => {
    expect(
      formatBoatWhen(new Date("2026-10-25T00:00:00Z"), new Date("2026-10-25T04:00:00Z"), MIAMI)
    ).toBe("Sat, Oct 24 · 8:00 PM – midnight");
  });

  it("words a trip across days", () => {
    expect(
      formatBoatWhen(new Date("2026-10-24T14:00:00Z"), new Date("2026-10-26T22:00:00Z"), MIAMI)
    ).toBe("Sat, Oct 24, 10:00 AM – Mon, Oct 26, 6:00 PM");
  });

  it("follows the clock across a DST change, with the zone and year when asked", () => {
    // Nov 1 2026: EDT → EST. 9:00 EST is 14:00Z.
    expect(
      formatBoatWhen(new Date("2026-11-01T14:00:00Z"), new Date("2026-11-01T17:00:00Z"), MIAMI, {
        year: true,
        zone: true,
      })
    ).toBe("Sun, Nov 1, 2026 · 9:00 AM – 12:00 PM EST");
  });

  it("names each time's own zone when a trip spans the DST change", () => {
    // 10:00 AM EDT Sat Oct 31 to 6:00 PM EST Mon Nov 2.
    expect(
      formatBoatWhen(new Date("2026-10-31T14:00:00Z"), new Date("2026-11-02T23:00:00Z"), MIAMI, {
        zone: true,
      })
    ).toBe("Sat, Oct 31, 10:00 AM EDT – Mon, Nov 2, 6:00 PM EST");
    // Within one night: 12:30 AM EDT to 3:00 AM EST on Nov 1.
    expect(
      formatBoatWhen(new Date("2026-11-01T04:30:00Z"), new Date("2026-11-01T08:00:00Z"), MIAMI, {
        zone: true,
      })
    ).toBe("Sun, Nov 1 · 12:30 AM EDT – 3:00 AM EST");
    // Without `zone`, nothing changes.
    expect(
      formatBoatWhen(new Date("2026-10-31T14:00:00Z"), new Date("2026-11-02T23:00:00Z"), MIAMI)
    ).toBe("Sat, Oct 31, 10:00 AM – Mon, Nov 2, 6:00 PM");
  });

  it("names a zone US English has no short name for by its city, never GMT+3", () => {
    // 10:00 AM to 2:00 PM in Athens (UTC+3 in June).
    expect(
      formatBoatWhen(
        new Date("2027-06-12T07:00:00Z"),
        new Date("2027-06-12T11:00:00Z"),
        "Europe/Athens",
        { zone: true }
      )
    ).toBe("Sat, Jun 12 · 10:00 AM – 2:00 PM Athens time");
  });

  it("drops the spaces around the dash for the screens when `tight`", () => {
    expect(
      formatBoatWhen(new Date("2026-10-24T14:00:00Z"), new Date("2026-10-24T18:00:00Z"), MIAMI, {
        tight: true,
      })
    ).toBe("Sat, Oct 24 · 10:00 AM–2:00 PM");
    expect(
      formatBoatWhen(new Date("2026-10-25T00:00:00Z"), new Date("2026-10-25T04:00:00Z"), MIAMI, {
        tight: true,
      })
    ).toBe("Sat, Oct 24 · 8:00 PM–midnight");
    expect(
      formatBoatWhen(new Date("2026-10-31T14:00:00Z"), new Date("2026-11-02T23:00:00Z"), MIAMI, {
        zone: true,
        tight: true,
      })
    ).toBe("Sat, Oct 31, 10:00 AM EDT–Mon, Nov 2, 6:00 PM EST");
  });
});

describe("labels", () => {
  it("names every stage", () => {
    for (const stage of TRIP_STAGES) expect(STAGE_LABELS[stage]).toBeTruthy();
  });
});

describe("sourceChoices", () => {
  it("leaves the marketplaces to the team, keeping the trip's own", () => {
    expect(sourceChoices(true, "DIRECT")).toEqual(BOOKING_SOURCES);
    const staff = sourceChoices(false, "DIRECT");
    expect(staff).not.toContain("BOATSETTER");
    expect(staff).not.toContain("GETMYBOAT");
    expect(staff).not.toContain("BACH");
    expect(sourceChoices(false, "BACH")).toContain("BACH");
  });
});
