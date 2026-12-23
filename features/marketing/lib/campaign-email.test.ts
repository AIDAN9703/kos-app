import { describe, expect, it } from "vitest";
import { renderCampaignEmail } from "./campaign-email";

const content = {
  previewText: "",
  heading: "New boats",
  body: "Hi {{first_name}}",
  imageUrl: null,
  buttonLabel: null,
  buttonUrl: null,
};
const WHY =
  "You're getting this because you signed up, booked, asked us a question or joined our list.";

describe("the foot of a campaign", () => {
  it("says why they got it and how to stop, in both versions of the email", () => {
    const { html, text } = renderCampaignEmail(content, {
      kind: "broadcast",
      mailingAddress: "1 Test Pier",
    });
    for (const version of [html, text]) {
      expect(version.split(WHY)).toHaveLength(2);
      expect(version).toContain("1 Test Pier");
      expect(version).toContain("{{{RESEND_UNSUBSCRIBE_URL}}}");
      expect(version).not.toContain("chartered with");
    }
    expect(html).toMatch(/<a href="\{\{\{RESEND_UNSUBSCRIBE_URL\}\}\}"[^>]*>Unsubscribe<\/a>/);
  });

  it("reads the same in the preview and a test send", () => {
    const { html, text } = renderCampaignEmail(content, {
      kind: "sample",
      mailingAddress: "",
      firstName: "Robin",
    });
    expect(html).toContain(WHY);
    expect(text).toContain(WHY);
  });
});
