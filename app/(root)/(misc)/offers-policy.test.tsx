import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OFFERS_POLICY } from "@/features/marketing/domain/email-words";
import PrivacyPage from "./privacy/page";
import TermsOfServicePage from "./terms-of-service/page";

/** The pages and the rule (14.2) say one thing: email is on until they stop it; texts need a yes. */
const words = (page: React.ReactElement) =>
  renderToStaticMarkup(page)
    .replace(/<[^>]+>/g, "")
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replace(/\s+/g, " ");

describe("the privacy page and the terms on offers by email", () => {
  it("say the same: who gets them, and how to stop", () => {
    for (const page of [words(<PrivacyPage />), words(<TermsOfServicePage />)]) {
      expect(page.split(OFFERS_POLICY)).toHaveLength(2);
    }
    for (const how of ["sign up", "book", "ask us a question", "join our list", "Unsubscribe"]) {
      expect(OFFERS_POLICY).toContain(how);
    }
  });

  it("no longer promise email only with consent, and still do for texts", () => {
    const privacy = words(<PrivacyPage />);
    expect(privacy).not.toContain("Send promotional offers and updates (with your consent)");
    expect(privacy).toContain("Send promotional offers and updates by text (with your consent)");
    expect(privacy).toContain("To unsubscribe, reply STOP");
    const terms = words(<TermsOfServicePage />);
    expect(terms).toContain("each needs its own consent");
    expect(terms).toContain(
      "You may opt in to marketing messages only by selecting the option for them"
    );
    expect(terms).toContain("Consent is not a condition of purchase");
  });

  it("promise not to pass on mobile numbers, which the carriers ask for", () => {
    const privacy = words(<PrivacyPage />);
    expect(privacy).toContain(
      "We do not share, sell or rent mobile numbers or consent to text messages to third parties or affiliates for marketing or promotional purposes."
    );
    expect(privacy).toContain("Message and data rates may apply.");
  });
});
