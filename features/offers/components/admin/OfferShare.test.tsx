import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { offerButton } from "@/features/marketing/lib/campaign-email";
import { OfferShare } from "./OfferShare";
import { qrSvg } from "./qr-code";

describe("an offer's Share panel", () => {
  const { url } = offerButton("HOLIDAY");
  const html = renderToStaticMarkup(<OfferShare code="HOLIDAY" url={url} />);

  it("has the link its emails carry, in words and as a QR code", () => {
    expect(html.replaceAll("<wbr/>", "")).toContain(">www.kosyachts.com/offer/HOLIDAY<");
    expect(html).toContain(`src="${qrSvg(url)}" alt="QR code for HOLIDAY"`);
  });

  it("copies the link and downloads the QR code, and leaves the gold button to the header", () => {
    expect(html).toContain("Copy link");
    expect(html).toContain("Download QR code");
    expect(html).not.toContain("bg-primary");
  });
});
