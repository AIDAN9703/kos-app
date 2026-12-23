import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { offerStartsAt } from "../../domain/offer-rules";
import type { OfferStatus } from "../../offer.types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {} }) }));
vi.mock("../../offers.actions", () => ({}));

const { OfferActions } = await import("./OfferActions");

/** The words of the buttons in the header; the ⋯ is closed. */
function header(status: OfferStatus, canEdit = true): string {
  return renderToStaticMarkup(
    <OfferActions
      offer={{
        id: "00000000-0000-4000-8000-000000000001",
        code: "HOLIDAY",
        status,
        startsAt: offerStartsAt("2026-12-20"),
        endsAt: null,
        maxUses: null,
        used: 0,
        locked: false,
        canEdit,
      }}
      emailHref={status === "LIVE" ? "/admin/marketing/campaigns/new?offer=1" : null}
    />
  );
}

describe("an offer's buttons", () => {
  it("shows the next steps, and keeps Deactivate and Delete in the menu", () => {
    const html = header("LIVE");
    for (const words of ["Copy link", ">New campaign<", ">Edit<", "More actions for HOLIDAY"]) {
      expect(html).toContain(words);
    }
    for (const words of ["Deactivate", "Delete"]) expect(html).not.toContain(words);
  });

  it("shows Activate on a deactivated one, where it's the next step", () => {
    expect(header("TURNED_OFF")).toContain(">Activate<");
    expect(header("LIVE")).not.toContain(">Activate<");
  });

  it("gives someone who may only look the link and a campaign, and no menu", () => {
    const html = header("LIVE", false);
    expect(html).toContain("Copy link");
    expect(html).toContain(">New campaign<");
    for (const words of [">Edit<", "More actions"]) expect(html).not.toContain(words);
  });
});
