import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { IDS } from "./field-ids";
import { draftOffer, newDraft, type OfferDraft, type OfferField } from "./offer-form-state";

vi.mock("@/features/trips/trip.actions", () => ({}));

const { DiscountFields, UsageLimitField, WebsiteField } = await import("./offer-fields");

const NOW = new Date("2026-12-22T17:00:00Z"); // noon in Miami
const REFUSED = "HOLIDAY has been used on a trip, so its terms can't change.";
const SAID = "has been used on a trip";

/** What a field gets from the form, once the server refused `field`. */
const part = (change: Partial<OfferDraft>, field?: OfferField) => ({
  draft: { ...newDraft("2026-12-22"), ...change },
  set: () => {},
  left: () => () => {},
  wrong: (asked: OfferField) => (asked === field ? REFUSED : undefined),
});

/** A field's box, as its tag. */
const box = (html: string, id: string) =>
  html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))?.[0];
/** What's said under it. */
const under = (html: string, id: string) =>
  html.match(new RegExp(`<p id="${id}-message"[^>]*>([^<]*)`))?.[1];
const times = (html: string) => html.split(SAID).length - 1;

describe("the discount", () => {
  const discount = (change: Partial<OfferDraft>, field?: OfferField) =>
    renderToStaticMarkup(<DiscountFields {...part(change, field)} />);

  it("finds each type's value as it was typed, and asks for a minimum only for an amount", () => {
    const typed = { percent: "7.5", amount: "200", minimum: "2,000" };
    const percent = discount({ ...typed, discountType: "PERCENT" });
    expect(box(percent, IDS.percentBps)).toContain('value="7.5"');
    expect(box(percent, IDS.minCharterCents)).toBeUndefined();
    const amount = discount({ ...typed, discountType: "DOLLARS" });
    expect(box(amount, IDS.percentBps)).toContain('value="200"');
    expect(box(amount, IDS.minCharterCents)).toContain('value="2,000"');
  });

  it("says a refusal once, under its value, and marks it, whichever type is picked", () => {
    for (const discountType of ["PERCENT", "DOLLARS"] as const) {
      for (const field of ["percentBps", "amountCents"] as const) {
        const html = discount({ discountType }, field);
        expect(times(html), `${discountType} ${field}`).toBe(1);
        expect(under(html, IDS.percentBps)).toContain(SAID);
        expect(box(html, IDS.percentBps)).toContain('aria-invalid="true"');
      }
    }
  });

  it("says a refused minimum under the minimum, and leaves the value alone", () => {
    const html = discount({ discountType: "DOLLARS" }, "minCharterCents");
    expect(times(html)).toBe(1);
    expect(under(html, IDS.minCharterCents)).toContain(SAID);
    expect(box(html, IDS.minCharterCents)).toContain('aria-invalid="true"');
    expect(box(html, IDS.percentBps)).toContain('aria-invalid="false"');
  });
});

describe("the usage limit", () => {
  const limit = (change: Partial<OfferDraft>, used?: number) =>
    renderToStaticMarkup(<UsageLimitField {...part(change)} used={used} />);

  it("asks for a total only once it's limited, and says how many are gone", () => {
    expect(box(limit({ limit: "50" }), IDS.maxUses)).toBeUndefined();
    const limited = limit({ limited: true, limit: "50" }, 9);
    expect(box(limited, IDS.maxUses)).toContain('value="50"');
    expect(under(limited, IDS.maxUses)).toBe("9 redeemed so far.");
    expect(under(limit({ limited: true }), IDS.maxUses)).toBeUndefined();
  });
});

describe("the website switch", () => {
  const site = (change: Partial<OfferDraft>) => {
    const field = part(change);
    const offer = draftOffer(field.draft, NOW);
    return under(
      renderToStaticMarkup(<WebsiteField {...field} offer={offer} now={NOW} />),
      IDS.showOnSite
    );
  };

  it("shows the line visitors read, once there's an offer to put in it", () => {
    const ready = { code: "holiday", percent: "10" };
    expect(site(ready)).not.toContain("HOLIDAY");
    expect(site({ showOnSite: true })).toBe("Applied automatically to eligible online bookings.");
    expect(site({ ...ready, showOnSite: true })).toContain(
      "Visitors see “HOLIDAY: 10% off your charter.”"
    );
    expect(site({ ...ready, showOnSite: true, openTo: "PICKED" })).toMatch(
      /^Applied automatically for selected customers once they sign in\. They see “HOLIDAY/
    );
  });
});
