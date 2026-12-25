import { describe, expect, it } from "vitest";
import { normalizeIcalUrl, parseCalendarEvents, syncWindow } from "../ical";

/** Tests for features/availability/ical.ts, the import's fetch-free half. */

const NY = "America/New_York";
const window = { from: new Date("2026-07-01T00:00:00Z"), to: new Date("2026-08-01T00:00:00Z") };

function ics(...events: string[]): string {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//EN", ...events, "END:VCALENDAR"].join(
    "\r\n"
  );
}

function vevent(lines: string[]): string {
  return ["BEGIN:VEVENT", "DTSTAMP:20260601T000000Z", ...lines, "END:VEVENT"].join("\r\n");
}

describe("parseCalendarEvents", () => {
  it("keeps a timed event as it is", async () => {
    const out = await parseCalendarEvents(
      ics(
        vevent([
          "UID:single-1",
          "DTSTART:20260710T140000Z",
          "DTEND:20260710T180000Z",
          "SUMMARY:Boatsetter booking",
        ])
      ),
      window,
      NY
    );
    expect(out).toEqual([
      {
        uid: "single-1",
        summary: "Boatsetter booking",
        startsAt: new Date("2026-07-10T14:00:00Z"),
        endsAt: new Date("2026-07-10T18:00:00Z"),
      },
    ]);
  });

  it("places an all-day event on the boat's local midnights", async () => {
    const event = vevent([
      "UID:allday-1",
      "DTSTART;VALUE=DATE:20260711",
      "DTEND;VALUE=DATE:20260712",
      "SUMMARY:Owner day",
    ]);
    const [ny] = await parseCalendarEvents(ics(event), window, NY);
    expect(ny.startsAt).toEqual(new Date("2026-07-11T04:00:00Z"));
    expect(ny.endsAt).toEqual(new Date("2026-07-12T04:00:00Z"));
    const [athens] = await parseCalendarEvents(ics(event), window, "Europe/Athens");
    expect(athens.startsAt).toEqual(new Date("2026-07-10T21:00:00Z"));
    expect(athens.endsAt).toEqual(new Date("2026-07-11T21:00:00Z"));
  });

  it("gives an all-day event with no end one day", async () => {
    const [out] = await parseCalendarEvents(
      ics(vevent(["UID:allday-2", "DTSTART;VALUE=DATE:20260715"])),
      window,
      NY
    );
    expect(out.startsAt).toEqual(new Date("2026-07-15T04:00:00Z"));
    expect(out.endsAt).toEqual(new Date("2026-07-16T04:00:00Z"));
  });

  it("leaves out cancelled events and events outside the window", async () => {
    const out = await parseCalendarEvents(
      ics(
        vevent([
          "UID:cancelled-1",
          "DTSTART:20260712T140000Z",
          "DTEND:20260712T150000Z",
          "STATUS:CANCELLED",
        ]),
        vevent(["UID:later-1", "DTSTART:20270801T140000Z", "DTEND:20270801T150000Z"]),
        vevent(["UID:before-1", "DTSTART:20260630T220000Z", "DTEND:20260701T000000Z"])
      ),
      window,
      NY
    );
    expect(out).toEqual([]);
  });

  it("makes a missing or backwards end one hour", async () => {
    const out = await parseCalendarEvents(
      ics(
        vevent(["UID:noend-1", "DTSTART:20260713T140000Z"]),
        vevent(["UID:backwards-1", "DTSTART:20260714T140000Z", "DTEND:20260714T130000Z"])
      ),
      window,
      NY
    );
    expect(out.map((e) => [e.uid, e.startsAt.toISOString(), e.endsAt.toISOString()])).toEqual([
      ["noend-1", "2026-07-13T14:00:00.000Z", "2026-07-13T15:00:00.000Z"],
      ["backwards-1", "2026-07-14T14:00:00.000Z", "2026-07-14T15:00:00.000Z"],
    ]);
  });

  it("expands a recurring event inside the window, without its EXDATEs", async () => {
    const out = await parseCalendarEvents(
      ics(
        vevent([
          "UID:weekly-1",
          "DTSTART:20260706T150000Z",
          "DTEND:20260706T170000Z",
          "RRULE:FREQ=WEEKLY;COUNT=6",
          "EXDATE:20260713T150000Z",
          "SUMMARY:Weekly charter",
        ])
      ),
      window,
      NY
    );
    expect(out.map((e) => e.startsAt.toISOString())).toEqual([
      "2026-07-06T15:00:00.000Z",
      "2026-07-20T15:00:00.000Z",
      "2026-07-27T15:00:00.000Z",
    ]);
    expect(out.every((e) => e.uid === "weekly-1" && e.summary === "Weekly charter")).toBe(true);
    expect(out.every((e) => e.endsAt.getTime() - e.startsAt.getTime() === 2 * 3_600_000)).toBe(
      true
    );
  });

  it("ends an all-day event with no real end at the next midnight, on the clock change too", async () => {
    // Sunday Nov 7, 2027 is 25 hours in New York.
    const [out] = await parseCalendarEvents(
      ics(vevent(["UID:allday-3", "DTSTART;VALUE=DATE:20271107", "DTEND;VALUE=DATE:20271107"])),
      { from: new Date("2027-11-01T00:00:00Z"), to: new Date("2027-12-01T00:00:00Z") },
      NY
    );
    expect(out.startsAt).toEqual(new Date("2027-11-07T04:00:00Z"));
    expect(out.endsAt).toEqual(new Date("2027-11-08T05:00:00Z"));
  });

  it("reads no events from a calendar with none", async () => {
    expect(await parseCalendarEvents(ics(), window, NY)).toEqual([]);
  });
});

describe("a time with no zone", () => {
  const year = { from: new Date("2027-01-01T00:00:00Z"), to: new Date("2028-01-01T00:00:00Z") };
  const charter = (day: string) =>
    vevent([`UID:c-${day}`, `DTSTART:${day}T100000`, `DTEND:${day}T140000`]);
  const read = async (text: string, timezone: string) =>
    (await parseCalendarEvents(text, year, timezone)).map(
      (e) => `${e.startsAt.toISOString().slice(0, 16)} ${e.endsAt.toISOString().slice(11, 16)}`
    );

  it("is on the boat's clock, in winter and in summer", async () => {
    const feed = ics(charter("20270115"), charter("20270715"));
    expect(await read(feed, NY)).toEqual(["2027-01-15T15:00 19:00", "2027-07-15T14:00 18:00"]);
    expect(await read(feed, "Europe/Athens")).toEqual([
      "2027-01-15T08:00 12:00",
      "2027-07-15T07:00 11:00",
    ]);
    expect(await read(feed, "America/Santo_Domingo")).toEqual([
      "2027-01-15T14:00 18:00",
      "2027-07-15T14:00 18:00",
    ]);
  });

  it("is on the calendar's own clock when it names one", async () => {
    const feed = (zone: string) => ics(`X-WR-TIMEZONE:${zone}`, charter("20270115"));
    expect(await read(feed("America/Chicago"), NY)).toEqual(["2027-01-15T16:00 20:00"]);
    // A name nobody knows is no zone: the boat's.
    expect(await read(feed("Marina Time"), NY)).toEqual(["2027-01-15T15:00 19:00"]);
  });

  it("keeps a repeating event's clock time across the clock changes, without its EXDATEs", async () => {
    const weekly = (first: string, skipped: string) =>
      ics(
        vevent([
          "UID:weekly-2",
          `DTSTART:${first}T100000`,
          `DTEND:${first}T140000`,
          "RRULE:FREQ=WEEKLY;COUNT=4",
          `EXDATE:${skipped}T100000`,
        ])
      );
    // The clocks go forward on Mar 14 and back on Nov 7.
    expect(await read(weekly("20270306", "20270320"), NY)).toEqual([
      "2027-03-06T15:00 19:00",
      "2027-03-13T15:00 19:00",
      "2027-03-27T14:00 18:00",
    ]);
    expect(await read(weekly("20271023", "20271030"), NY)).toEqual([
      "2027-10-23T14:00 18:00",
      "2027-11-06T14:00 18:00",
      "2027-11-13T15:00 19:00",
    ]);
    // Mar 28 in Athens.
    expect(await read(weekly("20270320", "20270410"), "Europe/Athens")).toEqual([
      "2027-03-20T08:00 12:00",
      "2027-03-27T08:00 12:00",
      "2027-04-03T07:00 11:00",
    ]);
  });

  it("moves the one date of a repeating event that was changed", async () => {
    const feed = ics(
      vevent([
        "UID:weekly-3",
        "DTSTART:20270702T100000",
        "DTEND:20270702T140000",
        "RRULE:FREQ=WEEKLY;UNTIL=20270716T100000",
      ]),
      vevent([
        "UID:weekly-3",
        "RECURRENCE-ID:20270709T100000",
        "DTSTART:20270709T150000",
        "DTEND:20270709T170000",
      ])
    );
    expect(await read(feed, NY)).toEqual([
      "2027-07-02T14:00 18:00",
      "2027-07-09T19:00 21:00",
      "2027-07-16T14:00 18:00",
    ]);
  });

  it("leaves a time that names its zone alone", async () => {
    const feed = ics(
      "X-WR-TIMEZONE:America/Chicago",
      vevent(["UID:z", "DTSTART:20270115T150000Z", "DTEND:20270115T190000Z"]),
      vevent([
        "UID:iana",
        "DTSTART;TZID=America/Denver:20270116T100000",
        "DTEND;TZID=America/Denver:20270116T140000",
      ]),
      vevent([
        "UID:outlook",
        'DTSTART;TZID="Pacific Standard Time":20270117T100000',
        'DTEND;TZID="Pacific Standard Time":20270117T140000',
      ]),
      vevent([
        "UID:offset",
        "DTSTART;TZID=GMT-3:20270118T100000",
        "DTEND;TZID=GMT-3:20270118T140000",
      ]),
      vevent([
        "UID:outlook-long",
        'DTSTART;TZID="(UTC-08:00) Pacific Time (US & Canada)":20270119T100000',
        'DTEND;TZID="(UTC-08:00) Pacific Time (US & Canada)":20270119T140000',
      ])
    );
    expect(await read(feed, NY)).toEqual([
      "2027-01-15T15:00 19:00",
      "2027-01-16T17:00 21:00",
      "2027-01-17T18:00 22:00",
      "2027-01-18T13:00 17:00",
      "2027-01-19T18:00 22:00",
    ]);
  });

  it("counts a zone name nobody can read as none, repeating or not", async () => {
    const lines = [
      "DTSTART;TZID=/example.com/Dock Clock:20270306T100000",
      "DTEND;TZID=/example.com/Dock Clock:20270306T140000",
    ];
    expect(await read(ics(vevent(["UID:odd", ...lines])), NY)).toEqual(["2027-03-06T15:00 19:00"]);
    expect(
      await read(ics(vevent(["UID:odd", ...lines, "RRULE:FREQ=WEEKLY;COUNT=2;INTERVAL=2"])), NY)
    ).toEqual(["2027-03-06T15:00 19:00", "2027-03-20T14:00 18:00"]);
  });

  it("reads past folded lines and a zone's own rules", async () => {
    const zoneRules = [
      "BEGIN:VTIMEZONE",
      "TZID:Europe/London",
      "BEGIN:STANDARD",
      "DTSTART:19701025T020000",
      "RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10",
      "TZOFFSETFROM:+0100",
      "TZOFFSETTO:+0000",
      "END:STANDARD",
      "END:VTIMEZONE",
    ].join("\r\n");
    const daily = vevent([
      "UID:daily-1",
      "DTSTART:20270115T100000",
      "DTEND:20270115T140000",
      "RRULE:FREQ=DAILY;COUNT=4",
      "EXDATE:20270116T100000,\r\n 20270117T100000",
    ]);
    expect(await read(ics(zoneRules, daily), NY)).toEqual([
      "2027-01-15T15:00 19:00",
      "2027-01-18T15:00 19:00",
    ]);
  });

  it("places the window's edge after the zone is known", async () => {
    // 9 PM on New Year's Eve in New York is already next year in UTC.
    const eve = vevent(["UID:eve", "DTSTART:20261231T170000", "DTEND:20261231T210000"]);
    expect(await read(ics(eve), NY)).toEqual(["2026-12-31T22:00 02:00"]);
  });

  it("keeps all-day events on the boat's days, whatever zone the calendar names", async () => {
    const days = vevent([
      "UID:days",
      "DTSTART;VALUE=DATE:20270313",
      "DTEND;VALUE=DATE:20270315",
      "RRULE:FREQ=WEEKLY;COUNT=2",
    ]);
    const out = await parseCalendarEvents(ics("X-WR-TIMEZONE:Europe/Athens", days), year, NY);
    expect(out.map((e) => [e.startsAt.toISOString(), e.endsAt.toISOString()])).toEqual([
      ["2027-03-13T05:00:00.000Z", "2027-03-15T04:00:00.000Z"],
      ["2027-03-20T04:00:00.000Z", "2027-03-22T04:00:00.000Z"],
    ]);
  });
});

describe("normalizeIcalUrl", () => {
  it("stores webcal links as https and trims", () => {
    expect(normalizeIcalUrl(" webcal://calendar.example.com/a.ics ")).toBe(
      "https://calendar.example.com/a.ics"
    );
    expect(normalizeIcalUrl("https://calendar.example.com/b.ics")).toBe(
      "https://calendar.example.com/b.ics"
    );
  });

  it("refuses anything that isn't an http(s) link", () => {
    expect(normalizeIcalUrl("")).toBeNull();
    expect(normalizeIcalUrl("   ")).toBeNull();
    expect(normalizeIcalUrl("not a link")).toBeNull();
    expect(normalizeIcalUrl("ftp://calendar.example.com/a.ics")).toBeNull();
    expect(normalizeIcalUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("syncWindow", () => {
  it("runs from a day back to a year ahead", () => {
    const now = new Date("2026-07-01T12:00:00Z");
    expect(syncWindow(now)).toEqual({
      from: new Date("2026-06-30T12:00:00Z"),
      to: new Date("2027-07-01T12:00:00Z"),
    });
  });
});
