import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { IDS } from "./field-ids";
import { newDraft } from "./offer-form-state";
import type { EditedOffer } from "./OfferForm";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock("../../offers.actions", () => ({}));
vi.mock("@/features/trips/trip.actions", () => ({}));

const { OfferForm } = await import("./OfferForm");

const HOLIDAY = { ...newDraft("2026-12-22"), code: "HOLIDAY", percent: "10" };
const EDITED: EditedOffer = {
  id: "00000000-0000-4000-8000-000000000001",
  locked: false,
  emailed: false,
  turnedOff: false,
  used: 0,
};

const form = (edited?: EditedOffer) =>
  renderToStaticMarkup(
    <OfferForm
      start={edited ? HOLIDAY : newDraft("2026-12-22")}
      edited={edited}
      serviceFeeBps={399}
      now={new Date("2026-12-22T17:00:00Z")}
    />
  );

/** The fields it shows, in the order they're met. */
const fields = (html: string) =>
  [...html.matchAll(/id="(offer-[a-z]+)"/g)]
    .map((m) => m[1])
    .filter((id) => Object.values(IDS).includes(id));
/** The boxes with the focus when the page opens. */
const focused = (html: string) =>
  [...html.matchAll(/<input[^>]*autofocus[^>]*>/gi)].map((m) => m[0].match(/id="([^"]*)"/)?.[1]);

describe("the offer form", () => {
  it("starts a new offer in its promo code, and asks for the discount next", () => {
    const html = form();
    expect(focused(html)).toEqual([IDS.code]);
    expect(fields(html)).toEqual([
      IDS.code,
      IDS.name,
      IDS.percentBps,
      IDS.startsOn,
      IDS.bookBy,
      IDS.openTo,
      IDS.showOnSite,
    ]);
    expect(html).toContain("Missing: promo code, discount value");
  });

  it("has one button that sends it, so Enter in a field presses that one", () => {
    const sends = form().match(/<button[^>]*type="submit"[^>]*>[^<]*/g);
    expect(sends).toHaveLength(1);
    expect(sends![0]).toMatch(/Create offer$/);
  });

  it("opens an offer nobody has yet with the same fields, and takes no focus", () => {
    const html = form(EDITED);
    expect(fields(html)).toEqual(fields(form()));
    expect(focused(html)).toEqual([]);
    expect(html).not.toContain("Locked terms");
    expect(html).toContain("No changes");
  });

  it("asks a locked offer only for what can still change", () => {
    const html = form({ ...EDITED, locked: true, used: 3 });
    expect(html).toContain("Locked terms");
    expect(fields(html)).toEqual([IDS.startsOn, IDS.bookBy, IDS.name, IDS.showOnSite]);
  });
});
