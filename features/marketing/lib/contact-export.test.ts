import { describe, expect, it } from "vitest";
import {
  CONTACTS_EXPORT_PATH,
  contactsCsv,
  contactsFileName,
  exportFilterFrom,
  exportHref,
  type ExportRow,
} from "./contact-export";
import { parseCsv } from "./contact-import";
import { peopleIn } from "./import-file";

const row = (o: Partial<ExportRow> = {}): ExportRow => ({
  email: "robin@guests.test",
  name: "Robin Shore",
  source: "import:Boat show",
  status: "SUBSCRIBED",
  smsSubscribed: false,
  createdAt: new Date("2026-03-02T15:00:00Z"),
  marketingConsentAt: new Date("2026-10-22T15:00:00Z"),
  marketingConsentSource: "import:Boat show: Signed up at our booth (agreed Mar 2026)",
  marketingUnsubscribedAt: null,
  ...o,
});

const lines = (csv: string) => csv.split("\r\n");

describe("contactsCsv", () => {
  it("writes the header and a line per person", () => {
    const csv = contactsCsv([row()]);
    expect(lines(csv)).toEqual([
      "Email,First name,Last name,List,Status,SMS status,Date added,Consent source,Date unsubscribed",
      "robin@guests.test,Robin,Shore,Boat show,Subscribed,,2026-10-22,Signed up at our booth (agreed Mar 2026),",
      "",
    ]);
  });

  it("says Unsubscribed with the day, and keeps when and how they first agreed", () => {
    const [, line] = lines(
      contactsCsv([
        row({
          source: "booking",
          status: "UNSUBSCRIBED",
          marketingConsentSource: "booking_form",
          marketingUnsubscribedAt: new Date("2026-11-03T02:30:00Z"),
        }),
      ])
    );
    // 2:30 AM UTC on Nov 3 is still Nov 2 on the team's calendar.
    expect(line).toBe(
      "robin@guests.test,Robin,Shore,Bookings,Unsubscribed,,2026-10-22,Booking form,2026-11-02"
    );
  });

  it("says who gets marketing SMS, and who isn't on the email list at all", () => {
    const [, line] = lines(contactsCsv([row({ status: "LEFT_OUT", smsSubscribed: true })]));
    expect(line.split(",").slice(4, 6)).toEqual(["Not subscribed", "Subscribed"]);
  });

  it("leaves the name empty when KOS only has a stand-in for one", () => {
    const [, line] = lines(contactsCsv([row({ name: "robin" })]));
    expect(line.split(",").slice(0, 3)).toEqual(["robin@guests.test", "", ""]);
  });

  it("dates someone with no yes on record from when KOS first had them", () => {
    const [, line] = lines(
      contactsCsv([
        row({ source: "added", marketingConsentAt: null, marketingConsentSource: null }),
      ])
    );
    expect(line).toBe("robin@guests.test,Robin,Shore,Added manually,Subscribed,,2026-03-02,,");
  });

  it("quotes commas and quotes, and never lets a cell start a formula", () => {
    const csv = contactsCsv([
      row({
        name: '=HYPERLINK("http://bad.test") Shore',
        source: "import:+Leads, 2026",
        marketingConsentSource: 'import:+Leads, 2026: @said "yes", twice (agreed -1)',
      }),
    ]);
    const [, line] = lines(csv);
    expect(line).toBe(
      [
        "robin@guests.test",
        `"'=HYPERLINK(""http://bad.test"")"`,
        "Shore",
        `"'+Leads, 2026"`,
        "Subscribed",
        "",
        "2026-10-22",
        `"'@said ""yes"", twice (agreed -1)"`,
        "",
      ].join(",")
    );
  });

  it("reads back in as the same people, with who unsubscribed still out", () => {
    const csv = contactsCsv([
      row(),
      row({
        email: "dana@guests.test",
        status: "UNSUBSCRIBED",
        // A yes to SMS doesn't put them back on the email list.
        smsSubscribed: true,
        marketingUnsubscribedAt: new Date("2026-11-03T15:00:00Z"),
      }),
    ]);
    const read = peopleIn(parseCsv(csv), "ADD");
    expect(read.people.map((p) => p.email)).toEqual(["robin@guests.test"]);
    expect(read.skipped.askedOut).toBe(1);
    expect(read.unreadColumns).toEqual([]);
  });

  it("is only the header for an empty list", () => {
    expect(lines(contactsCsv([]))).toHaveLength(2);
  });
});

describe("contactsFileName", () => {
  it("names the team's day", () => {
    // 11 PM in New York on Dec 22 is already Dec 23 in UTC.
    expect(contactsFileName(new Date("2026-12-23T04:00:00Z"))).toBe(
      "kos-mailing-list-2026-12-22.csv"
    );
  });
});

describe("the export's address", () => {
  it("carries the screen's search, list and view, and nothing for none", () => {
    expect(exportHref({ search: "", source: null, filter: null })).toBe(CONTACTS_EXPORT_PATH);
    const href = exportHref({ search: " robin ", source: "import:Boat show", filter: "pending" });
    expect(href).toBe(
      `${CONTACTS_EXPORT_PATH}?search=robin&source=import%3ABoat+show&filter=pending`
    );
  });

  it("reads back what it wrote", () => {
    const href = exportHref({ search: "dana", source: "staff", filter: "unsubscribed" });
    expect(exportFilterFrom(new URL(href, "https://kos.test").searchParams)).toEqual({
      search: "dana",
      list: "staff",
      filter: "unsubscribed",
    });
  });

  it("reads a bad address as the page does: cut, and an unknown view is none", () => {
    const params = new URLSearchParams({
      search: `  ${"x".repeat(300)} `,
      source: "y".repeat(200),
      filter: "everyone",
    });
    const f = exportFilterFrom(params);
    expect(f.search).toHaveLength(200);
    expect(f.list).toHaveLength(120);
    expect(f.filter).toBeNull();
    expect(exportFilterFrom(new URLSearchParams())).toEqual({
      search: undefined,
      list: null,
      filter: null,
    });
  });
});
