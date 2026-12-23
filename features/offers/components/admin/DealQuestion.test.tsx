import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DealQuestion } from "./DealQuestion";
import { newDraft, type DealChoice, type OfferField } from "./offer-form-state";

const REFUSED = "HOLIDAY is on a trip, so what it gives can't change.";

/** The question as it stands once the server refused the percent (or `field`). */
function question(deal: DealChoice | null, field: OfferField = "percentBps"): string {
  return renderToStaticMarkup(
    <DealQuestion
      draft={{ ...newDraft("2026-12-22"), deal }}
      set={() => {}}
      left={() => () => {}}
      wrong={(asked) => (asked === field ? REFUSED : undefined)}
    />
  );
}
const times = (html: string) => html.split("is on a trip").length - 1;

describe("what they get, once it's refused", () => {
  it("says why, once, whichever tile is picked", () => {
    for (const deal of [null, "FIVE", "TEN", "PERCENT", "DOLLARS"] as const) {
      expect(times(question(deal)), String(deal)).toBe(1);
    }
    expect(times(question("DOLLARS", "amountCents"))).toBe(1);
  });

  it("marks the tiles, unless the percent has a box of its own", () => {
    expect(question("TEN")).toContain("ring-destructive");
    expect(question("PERCENT")).not.toContain("ring-2 ring-destructive");
  });
});
