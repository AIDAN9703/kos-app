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

  it("reads no events from a calendar with none", async () => {
    expect(await parseCalendarEvents(ics(), window, NY)).toEqual([]);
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
