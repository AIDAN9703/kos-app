import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { draftExample, draftOffer, newDraft, type OfferDraft } from "./offer-form-state";
import { OfferSummary } from "./OfferSummary";

const TODAY = "2026-12-22";
const NOW = new Date("2026-12-22T17:00:00Z"); // noon in Miami

const summary = (change: Partial<OfferDraft>, saved = false) => {
  const draft = { ...newDraft(TODAY), ...change };
  return renderToStaticMarkup(
    <OfferSummary
      offer={draftOffer(draft, NOW)}
      saved={saved}
      example={draftExample(draft, 399)}
      now={NOW}
    />
  );
};
const BADGE = 'data-slot="badge"';
const ASKS = "Enter a minimum charter price";

describe("the Summary", () => {
  it("gives a status only to a saved offer: one being created isn't active yet", () => {
    expect(summary({ percent: "10", code: "HOLIDAY" })).not.toContain(BADGE);
    expect(summary({ percent: "10", code: "HOLIDAY" }, true)).toMatch(
      /data-slot="badge".*>Active</
    );
  });

  it("leads with the code and the discount, and says so while they're missing", () => {
    const words = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
    expect(words(summary({}))).toMatch(/^\|Summary\|No promo code yet\|No discount yet\|/);
    expect(words(summary({ code: "holiday", percent: "10" }))).toMatch(
      /^\|Summary\|HOLIDAY\|10% off the charter price\|All customers\|/
    );
  });

  it("asks a fixed amount for its minimum before it says what KOS keeps", () => {
    const amount = { discountType: "DOLLARS" as const, amount: "200" };
    expect(summary(amount)).toContain(ASKS);
    expect(summary(amount)).not.toContain("Example charter");
    expect(summary(amount)).not.toContain("KOS loses money");

    const whole = summary({ ...amount, minimum: "3,000" });
    expect(whole).not.toContain(ASKS);
    for (const words of ["Example charter", "$3,000", "$218"]) expect(whole).toContain(words);
  });

  it("works out a percentage at once, and asks for nothing before there's a discount", () => {
    expect(summary({ percent: "20" })).toContain("KOS loses money at this discount.");
    expect(summary({})).not.toContain(ASKS);
    expect(summary({ discountType: "DOLLARS" })).not.toContain(ASKS);
  });
});
