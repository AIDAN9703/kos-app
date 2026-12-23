import { describe, expect, it } from "vitest";
import { questionOf } from "./heading-question";

/** What a yes means under each of these, or null for one that isn't about marketing email. */
const reads = (headings: string[]) =>
  Object.fromEntries(headings.map((heading) => [heading, questionOf(heading)?.yes ?? null]));
const all = (headings: string[], yes: string | null) =>
  Object.fromEntries(headings.map((heading) => [heading, yes]));

describe("questionOf", () => {
  it("reads the question, whatever answers the heading offers and in whichever order", () => {
    const headings = [
      "Email Marketing (Yes | No)",
      "Email Marketing (No/Yes)",
      "Email Marketing Yes-No",
      "Email Marketing – No / Yes",
      "Email Marketing [Yes] [No]",
      "Email Marketing (Y or N)",
      "Email Marketing (true/false)",
      "Email Marketing (0/1)",
      "Email Marketing: on/off",
      "Email opt in (yes=1 no=0)",
      "Email opt in (1 = yes, 0 = no)",
      "Email Marketing (Yes/No/Not sure)",
      "Receive emails (Yes please / No thanks)",
      "Yes or No to marketing emails",
    ];
    expect(reads(headings)).toEqual(all(headings, "IN"));
    const out = ["No marketing emails (Y/N)", "Do not email: No/Yes", "Email opt-out yes=1 no=0"];
    expect(reads(out)).toEqual(all(out, "OUT"));
  });

  it("leaves out what a form promises beside its question", () => {
    const headings = [
      "Would you like offers by email? Unsubscribe anytime.",
      "Join our mailing list? (No spam, ever)",
      "Sign up for our newsletter (you can opt out at any time)",
      "Receive news and offers? There's no obligation",
      "Newsletter (not required)",
      "We never share your address. Would you like our newsletter?",
      "Join our list for offers. We'll never share your email.",
      "I agree to receive marketing emails and know I can unsubscribe at any time",
      "Do you agree to receive marketing emails? You may withdraw your consent.",
    ];
    expect(reads(headings)).toEqual(all(headings, "IN"));
  });

  it("reads one that asks the other way round", () => {
    const headings = [
      "Unsubscribed",
      "UNSUB_TIME",
      "emailOptOut",
      "email_unsubscribed",
      "Opted out of email: One to One",
      "Not subscribed",
      "No longer wants emails",
      "I don't want to receive marketing emails",
      "Tick if you do not want offers by email",
      "Would you like to stop receiving emails?",
      "Do not call or email",
      "Exclude from mailing list",
      "Marketing emails declined",
      "Email blacklist",
      "Emails off",
      "DND",
      "No contact",
    ];
    expect(reads(headings)).toEqual(all(headings, "OUT"));
  });

  it("doesn't guess when a yes could mean either", () => {
    const headings = [
      "Email Marketing (No = unsubscribed)",
      "Email Marketing (0=yes, 1=no)",
      "Email Marketing (blank = no)",
      "Subscribe / Unsubscribe",
      "Email opt in/out",
      "Email opt out/in",
      "Not unsubscribed",
      "Yes, no emails please",
      "Would you like offers by email? Tick if not",
      "Want offers by email? Tick to opt out",
      "You may opt out of marketing emails",
      "Newsletter (reply STOP to opt out)",
      "Newsletter: no more than one email a month",
      "Marketing emails (untick to stop)",
      "No spam emails",
      "Newsletter and texts",
    ];
    expect(reads(headings)).toEqual(all(headings, "UNCLEAR"));
  });

  it("takes in/out for a question about the list, by itself or beside a word for email", () => {
    const headings = [
      "Email in/out",
      "News in/out",
      "Emails: in or out?",
      "EMAIL_IN_OUT",
      "Email In-Out",
      "In/Out",
      "(In / Out)",
      "Out/In",
      "In/Out (Y/N)",
      "List in/out",
      "Status (In/Out)",
      "Newsletter and texts in/out",
    ];
    for (const heading of headings) {
      expect(questionOf(heading), heading).toMatchObject({
        yes: "UNCLEAR",
        sure: true,
        turned: false,
        onlyEmail: false,
      });
    }
    // An "in" under one of these may be in what it names.
    for (const heading of ["Do not contact in/out", "Unsubscribe list: in/out"]) {
      expect(questionOf(heading), heading).toMatchObject({ yes: "UNCLEAR", turned: true });
    }
  });

  it("leaves other columns alone", () => {
    const headings = [
      "Name",
      "Trip status",
      "Receive texts?",
      "Unsubscribe link",
      "Photo release opt out",
      "Email type",
      "Email verified",
      "No. of emails",
      "Emails sent",
      "Marketing source",
      "Promo code used",
      "Subscriber since",
      "Check in/out",
      "SMS in/out",
      "Trip status in/out",
    ];
    expect(reads(headings)).toEqual(all(headings, null));
  });

  it("knows a question from a word that may be one, and from when they answered", () => {
    for (const heading of ["Email Marketing", "Subscribed", "Newsletter", "OK to email"]) {
      expect(questionOf(heading), heading).toMatchObject({ sure: true, tellsWhen: false });
    }
    for (const heading of ["Emails", "News", "Offers", "Mailing list"]) {
      expect(questionOf(heading), heading).toMatchObject({ sure: false });
    }
    for (const heading of ["Opt-in date", "Date of opt-in", "OPTIN_IP", "Subscribed at"]) {
      expect(questionOf(heading), heading).toMatchObject({ yes: "IN", tellsWhen: true });
    }
    expect(questionOf("Unsubscribe reason")).toMatchObject({ yes: "OUT", takesReasons: true });
  });
});
