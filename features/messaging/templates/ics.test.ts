import { describe, expect, it } from "vitest";
import { calendarFile, foldLine, icsText, type CalendarEvent } from "./ics";

const event: CalendarEvent = {
  uid: "tb-1@kosyachts.com",
  startsAt: "2026-11-08T18:00:00.000Z",
  endsAt: "2026-11-09T00:00:00.000Z",
  issuedAt: "2026-10-22T15:04:30.000Z",
  summary: "KOS-1047 · Wavelength (captain)",
  location: "Bayside Marketplace, gate B",
  description: "14 guests\nNotes: no shoes; bring ice",
  tentative: false,
};

/** The unfolded lines of an .ics file. */
const unfold = (ics: string) => ics.replace(/\r\n /g, "").split("\r\n").filter(Boolean);

describe("calendarFile", () => {
  it("is one VEVENT in UTC, with CRLF line ends", () => {
    const ics = calendarFile(event);
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toContain("\n");
    expect(unfold(ics)).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//KOS Yachts//Trips//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      "UID:tb-1@kosyachts.com",
      "DTSTAMP:20261022T150430Z",
      // Minutes since 2026-01-01: a later version of the same UID is higher.
      "SEQUENCE:424264",
      "DTSTART:20261108T180000Z",
      "DTEND:20261109T000000Z",
      "SUMMARY:KOS-1047 · Wavelength (captain)",
      "LOCATION:Bayside Marketplace\\, gate B",
      "DESCRIPTION:14 guests\\nNotes: no shoes\\; bring ice",
      "STATUS:CONFIRMED",
      "TRANSP:OPAQUE",
      "END:VEVENT",
      "END:VCALENDAR",
    ]);
  });

  it("marks an unbooked trip tentative and leaves out a missing place", () => {
    const lines = unfold(calendarFile({ ...event, tentative: true, location: null }));
    expect(lines).toContain("STATUS:TENTATIVE");
    expect(lines.some((l) => l.startsWith("LOCATION"))).toBe(false);
  });

  it("orders versions by when they were issued", () => {
    const seq = (issuedAt: string) =>
      Number(
        unfold(calendarFile({ ...event, issuedAt }))
          .find((l) => l.startsWith("SEQUENCE:"))!
          .slice(9)
      );
    expect(seq("2026-10-22T15:05:00.000Z")).toBeGreaterThan(seq("2026-10-22T15:04:00.000Z"));
    expect(seq("2025-06-01T00:00:00.000Z")).toBe(0);
  });

  it("refuses a time that isn't one", () => {
    expect(() => calendarFile({ ...event, startsAt: "soon" })).toThrow(RangeError);
  });
});

describe("icsText and foldLine", () => {
  it("escapes backslashes, semicolons, commas and line breaks", () => {
    expect(icsText("a\\b;c,d\r\ne\nf")).toBe("a\\\\b\\;c\\,d\\ne\\nf");
  });

  it("folds at 75 octets, continuation lines starting with a space, never inside a character", () => {
    const line = `DESCRIPTION:${"é".repeat(60)}`; // 12 + 120 octets
    const folded = foldLine(line);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    for (const [i, part] of parts.entries()) {
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
      if (i > 0) expect(part.startsWith(" ")).toBe(true);
    }
    expect(parts.map((p, i) => (i === 0 ? p : p.slice(1))).join("")).toBe(line);
    expect(foldLine("SHORT:1")).toBe("SHORT:1");
  });
});
