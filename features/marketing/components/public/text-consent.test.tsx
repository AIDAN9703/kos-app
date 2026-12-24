import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  requestToBookSchema,
  termCharterInquirySchema,
} from "@/features/inquiries/inquiry.validation";
import {
  OFFER_TEXTS_AGREEMENT,
  OFFER_TEXTS_LABEL,
  TEXT_TERMS,
  TRIP_TEXTS_LABEL,
} from "@/features/marketing/domain/text-words";

/**
 * The boxes for texts on the public forms (rules 14.1, 14.9). Carriers approved these words and
 * check that the boxes start empty, apart, and aren't needed to send the form.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/shared/lib/auth/auth", () => ({ auth: {} }));

const { default: RequestTermCharter } = await import(
  "@/app/(root)/experiences/term-charters/RequestTermCharter"
);
const { default: RequestToBook } = await import(
  "@/features/_marketing/landing/components/RequestToBook"
);

describe("the words carriers approved", () => {
  it("are the registration's", () => {
    expect(TRIP_TEXTS_LABEL).toBe("Text me about my request and trips");
    expect(OFFER_TEXTS_AGREEMENT).toBe(
      "Text me offers and news. Automated texts from KOS Yachts to the number above. Consent is not a condition of purchase. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help."
    );
  });
});

describe.each([
  ["the home page's form", <RequestToBook key="home" />, requestToBookSchema],
  ["the term charters form", <RequestTermCharter key="term" />, termCharterInquirySchema],
] as const)("%s", (_name, form, schema) => {
  it("shows both boxes, empty, with the terms under them", () => {
    const html = renderToStaticMarkup(form);
    const at = [TRIP_TEXTS_LABEL, OFFER_TEXTS_LABEL, TEXT_TERMS].map((words) =>
      html.indexOf(words)
    );
    expect(at.every((i) => i > 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    // The two boxes and the terms of service's, none ticked.
    expect(html.match(/role="checkbox"/g)).toHaveLength(3);
    expect(html).not.toContain('aria-checked="true"');
  });

  it("doesn't need either", () => {
    const { smsConsent, offerTextsConsent } = schema.shape;
    expect([smsConsent.parse(undefined), offerTextsConsent.parse(undefined)]).toEqual([
      false,
      false,
    ]);
  });
});
