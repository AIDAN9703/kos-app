import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { offerEndsAt, offerStartsAt } from "../../domain/offer-rules";
import type { OfferPage, OfferTripRow } from "../../offer.types";
import { OfferDetailsPanel, OfferTripsPanel } from "./offer-panels";
import { OfferTicket } from "./OfferTicket";

const NOW = new Date("2026-12-22T17:00:00Z"); // noon in Miami

const page: OfferPage = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Holiday 2026",
  code: "HOLIDAY",
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
  openTo: "ANYONE",
  pickedCount: 0,
  startsAt: offerStartsAt("2026-12-20"),
  endsAt: offerEndsAt("2027-01-04"),
  maxUses: 50,
  showOnSite: false,
  status: "LIVE",
  used: 12,
  booked: 9,
  canEdit: true,
  locked: true,
  emailed: false,
  createdAt: new Date("2026-12-20T17:00:00Z"),
  createdByName: "Robin",
  money: null,
  trips: null,
  picked: null,
};

describe("the ticket", () => {
  it("shows the deal, the code, who, the last day and both counts", () => {
    const html = renderToStaticMarkup(<OfferTicket offer={page} now={NOW} />);
    for (const words of [
      "10%",
      "HOLIDAY",
      "Anyone, once each",
      "Book by Jan 4",
      "12 of 50 used",
      "9 booked",
    ]) {
      expect(html).toContain(words);
    }
  });
});

describe("the details", () => {
  it("lets an admin change what's left to change, and says what isn't", () => {
    const html = renderToStaticMarkup(<OfferDetailsPanel offer={page} now={NOW} />);
    expect(html).toContain(`/admin/marketing/offers/${page.id}/edit`);
    expect(html).toContain("The rest can.");
  });

  it("gives someone who may only look nothing to press", () => {
    const looks = { ...page, canEdit: false };
    const html = renderToStaticMarkup(<OfferDetailsPanel offer={looks} now={NOW} />);
    expect(html).not.toContain("href=");
    expect(html).not.toContain("The rest can.");
  });
});

describe("the trips", () => {
  const trip: OfferTripRow = {
    tripId: "00000000-0000-4000-8000-000000000042",
    number: 1042,
    guestName: "Dana Sample",
    stage: "CONFIRMED",
    createdAt: new Date("2026-12-21T15:00:00Z"),
    savedCents: 11500,
    totalCents: 107630,
  };
  const row = (change: Partial<OfferTripRow>) =>
    renderToStaticMarkup(<OfferTripsPanel trips={[{ ...trip, ...change }]} works now={NOW} />);

  it("says what each saved, that a cancelled one gave its use back, and when there's no price", () => {
    expect(row({})).toContain("$115 off");
    for (const stage of ["CANCELLED", "LOST"] as const) {
      expect(row({ stage })).toContain("Use given back");
      expect(row({ stage })).not.toContain("$115 off");
    }
    expect(row({ stage: "REQUESTED", savedCents: 0, totalCents: 0 })).toContain("Not priced yet");
  });

  it("says what to do when there are none, only while the code works", () => {
    const none = (works: boolean) =>
      renderToStaticMarkup(<OfferTripsPanel trips={[]} works={works} now={NOW} />);
    expect(none(true)).toContain("Send the link out");
    expect(none(false)).not.toContain("Send the link out");
  });
});
