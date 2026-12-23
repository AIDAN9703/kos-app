import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CampaignListItem } from "@/features/marketing/marketing.types";
import { offerEndsAt, offerStartsAt } from "../../domain/offer-rules";
import type { OfferPage, OfferTripRow } from "../../offer.types";
import { LockedTerms } from "./LockedTerms";
import { OfferBody, OfferFigures, OfferRedemptionsPanel, OfferTermsPanel } from "./offer-panels";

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

describe("the figures", () => {
  it("shows the redemptions against the limit, the bookings and the end date", () => {
    const html = renderToStaticMarkup(<OfferFigures offer={page} now={NOW} />);
    for (const words of ["12 of 50", "38 remaining", "Bookings", "Jan 4", "13 days left"]) {
      expect(html).toContain(words);
    }
  });

  it("shows money only to who the door gave it", () => {
    expect(renderToStaticMarkup(<OfferFigures offer={page} now={NOW} />)).not.toContain("$");
    const money = { guestsSavedCents: 103500, bookedCents: 968670, kosKeepsCents: 40311 };
    const html = renderToStaticMarkup(<OfferFigures offer={{ ...page, money }} now={NOW} />);
    for (const words of ["Revenue", "$9,686.70", "KOS keeps $403.11", "$1,035 in discounts"]) {
      expect(html).toContain(words);
    }
  });

  it("says when there's no limit, in the words of the form and the terms", () => {
    const html = renderToStaticMarkup(
      <OfferFigures offer={{ ...page, maxUses: null }} now={NOW} />
    );
    expect(html).toContain("Unlimited");
  });

  it("never counts below zero: a reopened trip can go past the limit", () => {
    const over = { ...page, maxUses: 5, used: 6, status: "USED_UP" as const };
    expect(renderToStaticMarkup(<OfferFigures offer={over} now={NOW} />)).toContain("0 remaining");
  });
});

describe("the terms", () => {
  const LOCKED = "are locked because";

  it("says every term, and which can't change any more", () => {
    const html = renderToStaticMarkup(<OfferTermsPanel offer={page} now={NOW} />);
    for (const words of [
      "10% off the charter price",
      "All customers",
      "Dec 20–Jan 4",
      "50 uses, one per customer",
      "Not shown",
      "Dec 20 by Robin",
      LOCKED,
    ]) {
      expect(html).toContain(words);
    }
  });

  it("gives the minimum charter price as an amount: the label says the rest", () => {
    const terms = { ...page, percentBps: null, amountCents: 20000, minCharterCents: 200000 };
    for (const html of [
      renderToStaticMarkup(<OfferTermsPanel offer={terms} now={NOW} />),
      renderToStaticMarkup(
        <LockedTerms offer={{ ...terms, limitMissing: false }} offerId={terms.id} />
      ),
    ]) {
      expect(html).toMatch(/Minimum charter price<.*>\$2,000</);
      expect(html).not.toContain("or more");
    }
  });

  it("says nothing about locks to someone who may only look, or before anyone has the code", () => {
    for (const change of [{ canEdit: false }, { locked: false }]) {
      const html = renderToStaticMarkup(
        <OfferTermsPanel offer={{ ...page, ...change }} now={NOW} />
      );
      expect(html).not.toContain(LOCKED);
    }
  });
});

describe("the redemptions", () => {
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
    renderToStaticMarkup(
      <OfferRedemptionsPanel trips={[{ ...trip, ...change }]} works now={NOW} />
    );

  it("says what each saved, that a cancelled one doesn't count, and when there's no price", () => {
    expect(row({})).toContain("$115");
    expect(row({})).toContain("$1,076.30");
    for (const stage of ["CANCELLED", "LOST"] as const) {
      expect(row({ stage })).toContain("Not counted");
      expect(row({ stage })).not.toContain("$115");
    }
    expect(row({ stage: "REQUESTED", savedCents: 0, totalCents: 0 })).toContain("Not priced");
  });

  it("says what to do when there are none, only while the code works", () => {
    const none = (works: boolean) =>
      renderToStaticMarkup(<OfferRedemptionsPanel trips={[]} works={works} now={NOW} />);
    expect(none(true)).toContain("Share the link");
    expect(none(false)).not.toContain("Share the link");
  });
});

describe("the page under the figures", () => {
  const campaign: CampaignListItem = {
    id: "00000000-0000-4000-8000-000000000007",
    name: "Holiday news",
    subject: "Sail into the new year",
    audience: "ALL",
    status: "DRAFT",
    imageUrl: null,
    offerCode: "HOLIDAY",
    plannedFor: null,
    scheduledAt: null,
    sentAt: null,
    failedSend: null,
    recipientCount: null,
    resendBroadcastId: null,
    results: null,
    updatedAt: NOW,
  };
  const body = (change: Partial<OfferPage>, campaigns: CampaignListItem[] = []) =>
    renderToStaticMarkup(
      <OfferBody offer={{ ...page, ...change }} campaigns={campaigns} works now={NOW} />
    );
  /** The terms are beside something: the only aside there is. */
  const BESIDE = '<aside aria-label="Terms"';

  it("gives the terms the whole width when there's nothing to put beside them", () => {
    for (const picked of [null, []]) {
      expect(body({ picked })).toContain("Terms");
      expect(body({ picked })).not.toContain(BESIDE);
    }
  });

  it("puts them beside the redemptions, the campaigns or the customers", () => {
    expect(body({ trips: [] })).toContain(BESIDE);
    expect(body({}, [campaign])).toContain(BESIDE);
    const picked = [{ customerId: "c", name: "Sam Sample", email: "sam@example.com" }];
    expect(body({ picked })).toContain(BESIDE);
  });

  it("keeps the campaigns in the main column, under the redemptions", () => {
    const html = body({ trips: [] }, [campaign]);
    const at = (words: string) => html.indexOf(words);
    expect(at("Redemptions")).toBeLessThan(at("Holiday news"));
    expect(at("Holiday news")).toBeLessThan(at(BESIDE));
  });
});
