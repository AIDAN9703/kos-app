import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ListingDraft } from "../../listing.types";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("../../listing.actions", () => ({ saveListingStepAction: vi.fn() }));

const { DocumentsForm } = await import("./DocumentsForm");

const shownDay = (insuranceExpiry: Date | null, timezone: string) => {
  const draft = { id: "b1", insuranceExpiry, timezone } as ListingDraft;
  const html = renderToStaticMarkup(<DocumentsForm draft={draft} advance />);
  return /type="date"[^>]*value="([^"]*)"/.exec(html)?.[1];
};

describe("the documents step's insurance date", () => {
  it("shows the last covered day on the boat's clock, not the server's", () => {
    // The end of Mar 31 in Miami is already Apr 1 in UTC.
    expect(shownDay(new Date("2027-04-01T03:59:59Z"), "America/New_York")).toBe("2027-03-31");
    expect(shownDay(new Date("2027-03-31T20:59:59Z"), "Europe/Athens")).toBe("2027-03-31");
    expect(shownDay(null, "America/New_York")).toBe("");
  });

  it("reads a date the form saved before (noon UTC) as the same day", () => {
    expect(shownDay(new Date("2027-03-31T12:00:00Z"), "America/New_York")).toBe("2027-03-31");
  });
});
