import { describe, expect, it } from "vitest";
import { RuleError, SlotTakenError, type RuleViolation } from "@/shared/lib/errors";
import {
  hideOtherTripRefs,
  hideTripRefsInText,
  hideTripRefsInViolations,
  ownTripsOnly,
} from "./hide-trip-refs";

const clash = () =>
  new SlotTakenError(
    [
      {
        boatId: "b1",
        startsAt: new Date("2027-02-10T14:00:00Z"),
        busyUntil: new Date("2027-02-10T19:00:00Z"),
        kind: "TRIP",
        tripRef: "KOS-1042",
      },
    ],
    "Kismet is busy at that time."
  );

const captainBusy: RuleViolation = {
  code: "CAPTAIN_BUSY",
  message: "Kismet's captain, Sam, is on KOS-1042, KOS-1043 at that time.",
  hard: true,
};

const importedEvents: RuleViolation = {
  code: "IMPORTED_CLASH",
  message:
    'Kismet and Lady Grey\'s imported calendar has "Reserved: J. Smith", an event at this time. ' +
    "Check with the owner, then go ahead if it's free.",
  hard: false,
};

const BOTH_BOATS = "Another calendar has Kismet and Lady Grey booked at that time.";

describe("other trips' numbers kept from viewers who see only their own", () => {
  it("drops a clash's conflicts for a broker and keeps the message and status", () => {
    const out = hideOtherTripRefs(clash(), false);
    expect(out).toBeInstanceOf(SlotTakenError);
    expect((out as SlotTakenError).conflicts).toEqual([]);
    expect((out as SlotTakenError).message).toBe("Kismet is busy at that time.");
    expect((out as SlotTakenError).status).toBe(409);
  });

  it("rewrites a busy captain's trips as another trip", () => {
    const out = hideOtherTripRefs(new RuleError([captainBusy]), false) as RuleError;
    expect(out).toBeInstanceOf(RuleError);
    expect(out.violations[0]?.message).toBe(
      "Kismet's captain, Sam, is on another trip at that time."
    );
    expect(out.message).not.toMatch(/KOS-\d/);
  });

  it("drops the owner's imported event titles from the staff warning", () => {
    const [v] = hideTripRefsInViolations([importedEvents], false);
    expect(v?.message).toBe(BOTH_BOATS);
    expect(v?.hard).toBe(false);
    const [one] = hideTripRefsInViolations(
      [
        {
          ...importedEvents,
          message:
            "Kismet's imported calendar has an event at this time. Check with the owner, then go ahead if it's free.",
        },
      ],
      false
    );
    expect(one?.message).toBe("Another calendar has Kismet booked at that time.");
  });

  it("keeps the boat's name when the event's title repeats the phrase", () => {
    const [v] = hideTripRefsInViolations(
      [
        {
          ...importedEvents,
          message:
            "Kismet's imported calendar has \"Mike's imported calendar has priority\" at this time. " +
            "Check with the owner, then go ahead if it's free.",
        },
      ],
      false
    );
    expect(v?.message).toBe("Another calendar has Kismet booked at that time.");
  });

  it("rewrites the warning holdTripDates throws, and it stays a warning", () => {
    const out = hideOtherTripRefs(new RuleError([importedEvents]), false) as RuleError;
    expect(out.message).not.toContain("J. Smith");
    expect(out.violations[0]?.hard).toBe(false);
    expect(out.status).toBe(400);
  });

  it("keeps the hard one first in a mixed rule error", () => {
    const mixed = hideOtherTripRefs(
      new RuleError([importedEvents, captainBusy]),
      false
    ) as RuleError;
    expect(mixed.message).toBe("Kismet's captain, Sam, is on another trip at that time.");
    expect(mixed.violations).toHaveLength(2);
    expect(mixed.violations[0]?.message).toBe(BOTH_BOATS);
  });

  it("leaves rule errors with nothing to hide as they are", () => {
    const plain = new RuleError([
      { code: "IN_PAST", message: "That time has passed.", hard: true },
    ]);
    expect(hideOtherTripRefs(plain, false)).toBe(plain);
    const guestWording = new RuleError([
      { code: "IMPORTED_CLASH", message: "This boat isn't available at that time.", hard: true },
    ]);
    expect(hideOtherTripRefs(guestWording, false)).toBe(guestWording);
    const otherCalendar = new RuleError([
      {
        code: "IMPORTED_CLASH",
        message: "Kismet is booked on another calendar at that time.",
        hard: false,
      },
    ]);
    expect(hideOtherTripRefs(otherCalendar, false)).toBe(otherCalendar);
  });

  it("leaves everything for staff who see every trip", () => {
    const error = clash();
    expect(hideOtherTripRefs(error, true)).toBe(error);
    const rule = new RuleError([captainBusy]);
    expect(hideOtherTripRefs(rule, true)).toBe(rule);
    expect(hideTripRefsInViolations([importedEvents], true)).toEqual([importedEvents]);
  });

  it("passes other errors through untouched", () => {
    const plain = new Error("boom");
    expect(hideOtherTripRefs(plain, false)).toBe(plain);
  });
});

describe("a trip's timeline for a viewer who sees only their own trips", () => {
  it("leaves out other trips in a stage change's captain flags", () => {
    expect(
      hideTripRefsInText(
        "Kismet's captain, Sam, is on KOS-1042 at that time. Lady Grey's captain, Ana, is on KOS-7, KOS-8 at that time."
      )
    ).toBe(
      "Kismet's captain, Sam, is on another trip at that time. Lady Grey's captain, Ana, is on another trip at that time."
    );
  });

  it("leaves out the trip a guest used their code up on", () => {
    expect(
      hideTripRefsInText(
        "Price: $936 → $1,040 · HOLIDAY taken off: This guest already used HOLIDAY on KOS-1042."
      )
    ).toBe(
      "Price: $936 → $1,040 · HOLIDAY taken off: This guest already used HOLIDAY on another trip."
    );
    expect(
      hideTripRefsInText("SAIL200 is for a first booking, and this guest already booked KOS-1042.")
    ).toBe("SAIL200 is for a first booking, and this guest already booked another trip.");
  });

  it("leaves out an imported event's title", () => {
    expect(
      hideTripRefsInText(
        "Imported calendar clash accepted by staff: Kismet's calendar has \"Reserved: J. Smith\" at this trip's time."
      )
    ).toBe(
      "Imported calendar clash accepted by staff: Kismet's calendar has an event at this trip's time."
    );
    expect(
      hideTripRefsInText("Kismet's imported calendar has \"Boatsetter #88\" at this trip's time.")
    ).toBe("Kismet's imported calendar has an event at this trip's time.");
  });

  it("leaves out a title that runs over two lines", () => {
    expect(
      hideTripRefsInText(
        "Kismet's imported calendar has \"Reserved\nJ. Smith\" at this trip's time."
      )
    ).toBe("Kismet's imported calendar has an event at this trip's time.");
    const [v] = hideTripRefsInViolations(
      [
        {
          ...importedEvents,
          message:
            'Kismet\'s imported calendar has "Reserved\nJ. Smith" at this time. ' +
            "Check with the owner, then go ahead if it's free.",
        },
      ],
      false
    );
    expect(v?.message).toBe("Another calendar has Kismet booked at that time.");
  });

  it("leaves other text, and no text, as it is", () => {
    expect(hideTripRefsInText("Reserved: paid online")).toBe("Reserved: paid online");
    expect(hideTripRefsInText("Inquiry became KOS-1042")).toBe("Inquiry became KOS-1042");
    expect(hideTripRefsInText(null)).toBeNull();
  });
});

describe("ownTripsOnly", () => {
  it("rethrows the hidden clash for a broker", async () => {
    await expect(
      ownTripsOnly(false, async () => {
        throw clash();
      })
    ).rejects.toMatchObject({ conflicts: [], message: "Kismet is busy at that time." });
  });

  it("rethrows any other error as the same object", async () => {
    const plain = new Error("boom");
    await expect(
      ownTripsOnly(false, async () => {
        throw plain;
      })
    ).rejects.toBe(plain);
  });

  it("rewrites the warnings a write returns for a broker", async () => {
    const out = await ownTripsOnly(false, async () => ({
      tripId: "t1",
      warnings: [importedEvents],
    }));
    expect(out.tripId).toBe("t1");
    expect(out.warnings[0]?.message).toBe(BOTH_BOATS);
  });

  it("returns staff results and results without warnings as they are", async () => {
    const staff = { tripId: "t1", warnings: [importedEvents] };
    expect(await ownTripsOnly(true, async () => staff)).toBe(staff);
    const plain = { expiresAt: new Date("2027-02-10T14:00:00Z") };
    expect(await ownTripsOnly(false, async () => plain)).toBe(plain);
    expect(await ownTripsOnly(false, async () => undefined)).toBeUndefined();
  });
});
