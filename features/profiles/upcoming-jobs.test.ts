import { describe, expect, it } from "vitest";
import {
  andList,
  endJobMessage,
  stopJobDescription,
  stopJobLabel,
  stopJobTitle,
  stopJobWarning,
  upcomingJobsFrom,
} from "./upcoming-jobs";

/** The words around Stop being a captain / Stop being crew. */

const NOW = new Date("2026-11-06T15:00:00Z");

const row = (o: { n: number; startsAt: string; timezone?: string; boat?: string }) => ({
  tripId: `t${o.n}`,
  tripNumber: o.n,
  tripBoatId: `tb${o.n}`,
  boatName: o.boat ?? "52ft Prestige",
  startsAt: new Date(o.startsAt),
  timezone: o.timezone ?? "America/New_York",
});

describe("upcomingJobsFrom", () => {
  it("names the trip and the day on the boat's clock, with the year only when it isn't this year", () => {
    expect(
      upcomingJobsFrom(
        [
          row({ n: 1006, startsAt: "2026-11-12T15:00:00Z" }),
          // 01:00 UTC on the 13th is still the 12th in Miami.
          row({ n: 1007, startsAt: "2026-11-13T01:00:00Z", boat: "Azimut 60" }),
          row({ n: 1042, startsAt: "2027-01-02T16:00:00Z" }),
        ],
        NOW
      )
    ).toEqual([
      {
        tripId: "t1006",
        tripBoatId: "tb1006",
        ref: "KOS-1006",
        boatName: "52ft Prestige",
        day: "Thu, Nov 12",
      },
      {
        tripId: "t1007",
        tripBoatId: "tb1007",
        ref: "KOS-1007",
        boatName: "Azimut 60",
        day: "Thu, Nov 12",
      },
      {
        tripId: "t1042",
        tripBoatId: "tb1042",
        ref: "KOS-1042",
        boatName: "52ft Prestige",
        day: "Sat, Jan 2, 2027",
      },
    ]);
  });
});

describe("the dialog's words", () => {
  const jobs = upcomingJobsFrom(
    [
      row({ n: 1006, startsAt: "2026-11-12T15:00:00Z" }),
      row({ n: 1007, startsAt: "2026-11-14T15:00:00Z" }),
    ],
    NOW
  );

  it("names the job", () => {
    expect(stopJobTitle("captain", "Ana Ruiz")).toBe("Stop Ana Ruiz being a captain?");
    expect(stopJobTitle("crew", "Ana Ruiz")).toBe("Stop Ana Ruiz being crew?");
    expect(stopJobLabel("captain")).toBe("Stop being a captain");
    expect(stopJobLabel("crew")).toBe("Stop being crew");
    expect(stopJobDescription("captain")).toMatch(/license details are kept/);
    expect(stopJobDescription("crew")).toMatch(/make them crew again/);
  });

  it("warns only when there are trips, and says a captain is told and each trip needs a new one", () => {
    expect(stopJobWarning("captain", [])).toBeNull();
    expect(stopJobWarning("crew", [])).toBeNull();
    expect(stopJobWarning("captain", jobs)).toBe(
      "They're the captain on these trips. They'll be taken off them and told, and each will need a new captain."
    );
    expect(stopJobWarning("captain", jobs.slice(0, 1))).toBe(
      "They're the captain on this trip. They'll be taken off it and told, and it will need a new captain."
    );
    expect(stopJobWarning("crew", jobs)).toBe(
      "They're crew on these trips. They'll be taken off them."
    );
    // Two boats of one trip are one trip.
    expect(stopJobWarning("crew", [jobs[0], { ...jobs[0], tripBoatId: "tb-2" }])).toBe(
      "They're crew on this trip. They'll be taken off it."
    );
  });
});

describe("endJobMessage", () => {
  it("names the trips the save changed", () => {
    expect(endJobMessage("captain", [])).toBe("No longer a captain.");
    expect(endJobMessage("captain", ["KOS-1006"])).toBe(
      "No longer a captain. Taken off KOS-1006: it needs a new captain."
    );
    expect(endJobMessage("captain", ["KOS-1006", "KOS-1007"])).toBe(
      "No longer a captain. Taken off KOS-1006 and KOS-1007: each needs a new captain."
    );
    expect(endJobMessage("crew", [])).toBe("No longer crew.");
    expect(endJobMessage("crew", ["KOS-1006", "KOS-1007", "KOS-1009"])).toBe(
      "No longer crew. Taken off KOS-1006, KOS-1007 and KOS-1009."
    );
  });

  it("joins words the way people write them", () => {
    expect(andList([])).toBe("");
    expect(andList(["a"])).toBe("a");
    expect(andList(["a", "b"])).toBe("a and b");
    expect(andList(["a", "b", "c"])).toBe("a, b and c");
  });
});
