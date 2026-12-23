import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DiscountPanel } from "./DiscountPanel";
import { IDS } from "./field-ids";
import { newDraft, type DiscountType, type OfferField } from "./offer-form-state";

const REFUSED = "HOLIDAY has been used on a trip, so its terms can't change.";
const SAID = "has been used on a trip";

/** The panel once the server refused `field`. */
const panel = (discountType: DiscountType, field: OfferField) =>
  renderToStaticMarkup(
    <DiscountPanel
      draft={{ ...newDraft("2026-12-22"), discountType }}
      set={() => {}}
      left={() => () => {}}
      wrong={(asked) => (asked === field ? REFUSED : undefined)}
    />
  );

/** A field's box, as its tag. */
const box = (html: string, id: string) =>
  html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))?.[0];
/** What's said under it. */
const under = (html: string, id: string) =>
  html.match(new RegExp(`<p id="${id}-message"[^>]*>([^<]*)`))?.[1];
const times = (html: string) => html.split(SAID).length - 1;

describe("the discount, once it's refused", () => {
  it("says why once, under its value, and marks it, whichever type is picked", () => {
    for (const type of ["PERCENT", "DOLLARS"] as const) {
      for (const field of ["percentBps", "amountCents"] as const) {
        const html = panel(type, field);
        expect(times(html), `${type} ${field}`).toBe(1);
        expect(under(html, IDS.percentBps)).toContain(SAID);
        expect(box(html, IDS.percentBps)).toContain('aria-invalid="true"');
      }
    }
  });

  it("says a refused minimum under the minimum, and leaves the value alone", () => {
    const html = panel("DOLLARS", "minCharterCents");
    expect(times(html)).toBe(1);
    expect(under(html, IDS.minCharterCents)).toContain(SAID);
    expect(box(html, IDS.minCharterCents)).toContain('aria-invalid="true"');
    expect(box(html, IDS.percentBps)).toContain('aria-invalid="false"');
  });
});
