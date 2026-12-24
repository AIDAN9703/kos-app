import { describe, expect, it } from "vitest";
import { renderCampaignEmail, type CampaignEmailContent } from "./campaign-email";

const content = {
  previewText: "",
  heading: "New boats",
  body: "Hi {{first_name}}",
  imageUrl: null,
  buttonLabel: null,
  buttonUrl: null,
  offer: null,
};
const sample = { kind: "sample", mailingAddress: "1 Test Pier", firstName: "Robin" } as const;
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

describe("the image", () => {
  const src = (imageUrl: string) =>
    renderCampaignEmail({ ...content, imageUrl }, sample)
      .html.split('<tr><td><img src="')[1]
      ?.split('"')[0];

  it("goes at a size a phone opens fast, whatever was uploaded", () => {
    expect(src("https://ik.imagekit.io/test/boat.png?updatedAt=1")).toBe(
      "https://ik.imagekit.io/test/boat.png?updatedAt=1&amp;tr=w-1200%2Cc-at_max%2Cf-jpg%2Cq-80"
    );
  });

  it("stays as it is from another host", () => {
    expect(src("https://example.com/boat.jpg")).toBe("https://example.com/boat.jpg");
  });
});

describe("the offer in an email", () => {
  const holiday = { code: "HOLIDAY", gives: "10% off the charter", bookBy: "Mon, Jan 4" };
  const render = (c: Partial<CampaignEmailContent>) =>
    renderCampaignEmail({ ...content, ...c }, sample);

  it("shows the code, what it gives and its last day, with a button that books with it", () => {
    const { html, text } = render({ offer: holiday });
    expect(html).toMatch(/font-size:30px[^>]*>HOLIDAY</);
    expect(html).toContain("10% off the charter");
    expect(html).toContain("Book by Mon, Jan 4");
    expect(html).toMatch(
      /<a href="https:\/\/www\.kosyachts\.com\/offer\/HOLIDAY"[^>]*>Book with HOLIDAY<\/a>/
    );
    expect(text).toContain("HOLIDAY: 10% off the charter. Book by Mon, Jan 4.");
    expect(text).toContain("Book with HOLIDAY: https://www.kosyachts.com/offer/HOLIDAY");
  });

  it("says no last day when it has none", () => {
    const { html, text } = render({ offer: { ...holiday, bookBy: null } });
    expect(html).not.toContain("Book by");
    expect(text).toContain("HOLIDAY: 10% off the charter.\n");
  });

  it("keeps the button the team typed", () => {
    const { html } = render({
      offer: holiday,
      buttonLabel: "See this boat",
      buttonUrl: "https://www.kosyachts.com/boats",
    });
    expect(html).toContain(">See this boat</a>");
    expect(html).not.toContain("Book with HOLIDAY");
  });

  it("adds nothing without an offer", () => {
    expect(render({}).html).not.toContain("/offer/");
  });
});

describe("one person's email", () => {
  it("has their name and their own unsubscribe link, safely in the page", () => {
    const { html, text } = renderCampaignEmail(content, {
      kind: "single",
      mailingAddress: "1 Test Pier",
      firstName: "Sam <b>$&",
      unsubscribeUrl: "https://www.kosyachts.com/unsubscribe/abc?x=1&y=2",
    });
    expect(html).toContain("Hi Sam &lt;b&gt;$&amp;");
    expect(html).toContain('href="https://www.kosyachts.com/unsubscribe/abc?x=1&amp;y=2"');
    expect(text).toContain("Hi Sam <b>$&");
    expect(text).toContain("https://www.kosyachts.com/unsubscribe/abc?x=1&y=2");
    expect(html).not.toContain("RESEND_");
  });
});
