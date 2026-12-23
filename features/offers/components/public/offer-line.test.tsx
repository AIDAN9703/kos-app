import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OfferSiteLine } from "@/features/offers/offer.types";
import { OfferLine } from "./OfferLine";

const myOfferLine = vi.hoisted(() => vi.fn<() => Promise<OfferSiteLine | null>>());
vi.mock("@/features/offers/my-offer.actions", () => ({ myOfferLine }));

const works: OfferSiteLine = {
  code: "HOLIDAY",
  works: true,
  text: "HOLIDAY: 10% off your charter. Book by Jan 4.",
};
const over: OfferSiteLine = { code: "HOLIDAY", works: false, text: "That code ended on Jan 4." };

describe("the slim line", () => {
  it("says what the code gives, with the code standing out", () => {
    const html = renderToStaticMarkup(<OfferLine line={works} />);
    expect(html).toMatch(/<span[^>]*>HOLIDAY<\/span>: 10% off your charter\. Book by Jan 4\.<\/p>/);
  });

  it("says a code is over in plain words", () => {
    expect(renderToStaticMarkup(<OfferLine line={over} />)).toContain(
      ">That code ended on Jan 4.<"
    );
  });
});

describe("asking for the line", () => {
  beforeEach(() => {
    vi.resetModules();
    myOfferLine.mockReset();
  });

  it("asks once when two parts of the page ask together: a code that's over is only said once", async () => {
    myOfferLine.mockResolvedValueOnce(over).mockResolvedValue(null);
    const { askOfferLine, lastOfferLine } = await import("./ask-offer-line");
    expect(await Promise.all([askOfferLine(), askOfferLine()])).toEqual([over, over]);
    expect(myOfferLine).toHaveBeenCalledTimes(1);
    // Said on arrival, not kept for the next page.
    expect(lastOfferLine()).toBeNull();
  });

  it("keeps a line that works for the next page, and asks again there", async () => {
    myOfferLine.mockResolvedValueOnce(works).mockResolvedValueOnce(null);
    const { askOfferLine, lastOfferLine } = await import("./ask-offer-line");
    await askOfferLine();
    expect(lastOfferLine()).toEqual(works);
    expect(await askOfferLine()).toBeNull();
    expect(lastOfferLine()).toBeNull();
  });

  it("shows nothing when it can't ask", async () => {
    myOfferLine.mockRejectedValueOnce(new Error("offline"));
    const { askOfferLine } = await import("./ask-offer-line");
    expect(await askOfferLine()).toBeNull();
  });
});
