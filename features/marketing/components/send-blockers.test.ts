import { describe, expect, it } from "vitest";
import {
  campaignProblem,
  emptyAudienceProblem,
  NOTHING_TO_PRESS,
  pendingProblem,
} from "@/features/marketing/domain/campaign-rules";
import { NOT_A_DRAFT } from "@/features/marketing/domain/campaign-words";
import type { CampaignOffer } from "@/features/marketing/marketing.types";
import {
  fixWords,
  inputProblems,
  NEEDS_SUPER_ADMIN,
  nextBlocker,
  pageStops,
  progressWords,
  refusedInput,
  sectionProblem,
  sendBlockers,
  type SendBlocker,
} from "./send-blockers";

// Noon on Tue, Dec 22, 2026 in Miami.
const NOW = new Date("2026-12-22T17:00:00Z");

const HOLIDAY: CampaignOffer = {
  id: "00000000-0000-4000-8000-000000000001",
  code: "HOLIDAY",
  name: "Holiday 2026",
  gives: "10% off the charter",
  openTo: "ANYONE",
  startsAt: new Date("2026-12-20T05:00:00Z"),
  endsAt: new Date("2027-01-05T04:59:59Z"),
  status: "LIVE",
};

const READY = {
  subject: "Summer on the water",
  previewText: "",
  heading: "Your charter is waiting",
  body: "Hi {{first_name}}, [pick a boat](https://www.kosyachts.com)",
  buttonLabel: null,
  buttonUrl: null,
  offerId: null,
  textBody: "",
};

const blockers = (o: Partial<Parameters<typeof sendBlockers>[0]> = {}) =>
  sendBlockers({
    fields: READY,
    offer: null,
    textRecipients: 40,
    smsConnected: true,
    when: { later: false, day: null, minutes: null },
    now: NOW,
    mailingAddress: "1 Harbor Way, Miami, FL 33101",
    canEditAddress: false,
    pendingRemovals: 0,
    recipients: 12,
    elsewhere: true,
    refused: null,
    ...o,
  });

const fieldsOf = (list: SendBlocker[]) =>
  list.flatMap((b) => (b.kind === "field" ? [[b.field, b.message]] : []));
/** One word each, in order: the field's id, or what kind of thing it is. */
const spots = (list: SendBlocker[]) => list.map((b) => (b.kind === "field" ? b.field : b.kind));

describe("sendBlockers", () => {
  it("has nothing to say for a campaign that's ready", () => {
    expect(blockers()).toEqual([]);
  });

  it("asks whoever may change settings to type the address in", () => {
    const [b] = blockers({ mailingAddress: null, canEditAddress: true });
    expect(b).toMatchObject({ kind: "address", canFix: true });
    expect(b.message).toMatch(/mailing address/);
  });

  it("tells anyone else that a super admin adds it", () => {
    expect(blockers({ mailingAddress: "  ", canEditAddress: false })).toEqual([
      { kind: "address", canFix: false, message: NEEDS_SUPER_ADMIN },
    ]);
    expect(NEEDS_SUPER_ADMIN).toBe("A super admin needs to add the mailing address.");
  });

  it("jumps to the subject line, the body and the button's missing half", () => {
    expect(fieldsOf(blockers({ fields: { ...READY, subject: " " } }))).toEqual([
      ["subject", "Enter a subject line."],
    ]);
    expect(fieldsOf(blockers({ fields: { ...READY, heading: "", body: " " } }))).toEqual([
      ["body", "Enter a headline or body."],
    ]);
    expect(fieldsOf(blockers({ fields: { ...READY, buttonLabel: "Book" } }))).toEqual([
      ["button-url", "Enter a button link."],
    ]);
    expect(
      fieldsOf(blockers({ fields: { ...READY, buttonUrl: "https://www.kosyachts.com" } }))
    ).toEqual([["button-label", "Enter button text."]]);
  });

  it("takes the cursor to a gap a starter left", () => {
    const body = "Hi, [add the boat's name] is ready: https://www.kosyachts.com";
    expect(blockers({ fields: { ...READY, body } })).toEqual([
      {
        kind: "field",
        section: "CONTENT",
        field: "body",
        what: "template details",
        missing: true,
        message: "Replace the placeholder [add the boat's name].",
      },
    ]);
  });

  it("offers Sync for people who still have to come off", () => {
    expect(blockers({ pendingRemovals: 1 })).toEqual([
      {
        kind: "sync",
        message:
          "1 contact has to be removed from Resend, the email service, before this can be sent.",
      },
    ]);
    expect(blockers({ pendingRemovals: 1200 })[0].message).toMatch(
      /^1,200 contacts have to be removed from Resend/
    );
  });

  it("sends an empty audience back to the audience picker", () => {
    const list = blockers({ recipients: 0 });
    expect(fieldsOf(list)).toEqual([["audience", emptyAudienceProblem(false)]]);
    expect(sectionProblem(list, "AUDIENCE")).toBe("No recipients");
  });

  it("goes to Contacts when no audience has anyone", () => {
    expect(blockers({ recipients: 0, elsewhere: false })).toEqual([
      {
        kind: "field",
        section: "AUDIENCE",
        field: "audience",
        what: "No recipients",
        missing: false,
        href: "/admin/marketing/mailing-list",
        message: emptyAudienceProblem(false),
      },
    ]);
  });

  it("asks for an offer or a button when there's nothing to press, once it's written", () => {
    const fields = { ...READY, body: "Come out with us." };
    expect(blockers({ fields })).toEqual([
      {
        kind: "field",
        section: "CONTENT",
        field: "button-label",
        what: "offer or button",
        missing: true,
        message: NOTHING_TO_PRESS,
      },
    ]);
    expect(blockers({ fields: { ...fields, offerId: HOLIDAY.id }, offer: HOLIDAY })).toEqual([]);
    expect(fieldsOf(blockers({ fields: { ...READY, heading: "", body: "" } }))).toEqual([
      ["body", "Enter a headline or body."],
    ]);
  });

  it("off the live site, says only test addresses get campaigns", () => {
    const [b] = blockers({ recipients: 0, testAddressesOnly: true });
    expect(b).toMatchObject({ kind: "field", field: "audience", what: "No recipients" });
    expect(b.message).toBe(emptyAudienceProblem(true));
    expect(b.message).toMatch(/test addresses/);
  });

  it("says it in the send flow's own words", () => {
    expect(blockers({ pendingRemovals: 3 })[0].message).toBe(pendingProblem(3));
  });

  it("holds a send while the server refuses the words on screen, pointing at the field", () => {
    const list = blockers({
      refused: {
        error: "Links must start with https://",
        fieldErrors: { buttonUrl: ["Links must start with https://"] },
      },
    });
    expect(list).toEqual([
      {
        kind: "field",
        section: "CONTENT",
        field: "button-url",
        what: "Not saved",
        missing: false,
        message: "Not saved: Links must start with https://",
      },
    ]);
  });

  it("says to reload the page for a refusal no field can fix", () => {
    const refused = { error: "Campaign not found.", fieldErrors: null };
    const list = blockers({ refused });
    expect(list).toMatchObject([
      { kind: "field", section: null, field: null, message: "Not saved: Campaign not found." },
    ]);
    // In the amber block, since no field says it. The bar says it isn't saved by itself.
    expect(pageStops(list)).toEqual(list);
    expect(list.map((b) => (b.kind === "field" ? fixWords(b) : null))).toEqual(["Reload page"]);
    expect(progressWords(list)).toBeNull();
    expect(refusedInput(refused)).toBeNull();
  });

  it("says only that it went out meanwhile, whatever else is missing", () => {
    const list = blockers({
      fields: { ...READY, subject: "" },
      mailingAddress: null,
      refused: { error: NOT_A_DRAFT, fieldErrors: null },
    });
    expect(list).toEqual([
      { kind: "gone", message: `${NOT_A_DRAFT} Your latest changes weren't included.` },
    ]);
  });

  it("lists every blocker at once, the address first", () => {
    const list = blockers({
      fields: { ...READY, subject: "", buttonLabel: "Book" },
      mailingAddress: null,
      pendingRemovals: 2,
      recipients: 0,
    });
    expect(spots(list)).toEqual(["address", "subject", "button-url", "sync", "audience"]);
  });

  it("says the content problems the send flow checks, in its order and words", () => {
    const cases = [
      READY,
      { ...READY, subject: "" },
      { ...READY, heading: "", body: "" },
      { ...READY, subject: "", heading: "", body: "" },
      { ...READY, buttonLabel: "Book" },
      { ...READY, buttonUrl: "https://www.kosyachts.com" },
      { ...READY, subject: "", buttonUrl: "https://www.kosyachts.com" },
      { ...READY, heading: "", body: "Only a body" },
      { ...READY, body: "Come out with us." },
      { ...READY, body: "Come out with us.", buttonLabel: "Book" },
      { ...READY, subject: "Meet [add the boat's name]", buttonLabel: "See this boat" },
    ];
    for (const fields of cases) {
      const first = blockers({ fields }).find((b) => b.kind === "field");
      expect(first?.message ?? null).toBe(campaignProblem(fields, "1 Harbor Way"));
    }
  });
});

describe("the offer and the time", () => {
  const offerStop = (offer: Partial<CampaignOffer>, when = {}) =>
    blockers({
      offer: { ...HOLIDAY, ...offer },
      when: { later: false, day: null, minutes: null, ...when },
    }).find((b) => b.kind === "field" && b.section === "OFFER");

  it("asks for another offer when the code won't work the day the email goes", () => {
    expect(offerStop({})).toBeUndefined();
    expect(offerStop({ status: "TURNED_OFF" })).toEqual({
      kind: "field",
      section: "OFFER",
      field: "offer",
      what: "Offer unavailable",
      missing: false,
      message: "HOLIDAY is deactivated. Select another offer, or remove it.",
    });
    const ends = { later: true, day: "2027-01-10", minutes: 600 };
    expect(offerStop({}, ends)?.message).toMatch(
      /^HOLIDAY ends on Jan 4, before the email is sent/
    );
    // The day is enough to know: its time can still be missing.
    expect(offerStop({}, { ...ends, minutes: null })?.message).toMatch(/^HOLIDAY ends on Jan 4/);
  });

  it("asks for the time of a planned day", () => {
    const when = { later: true, day: "2026-12-26", minutes: null };
    expect(blockers({ when })).toEqual([
      {
        kind: "field",
        section: "SCHEDULE",
        field: "send-time",
        what: "send time",
        missing: true,
        message: "Select a time.",
      },
    ]);
  });

  it("asks for the date and the time together, the cursor going to the date first", () => {
    const list = blockers({ when: { later: true, day: null, minutes: null } });
    expect(fieldsOf(list)).toEqual([
      ["send-day", "Select a date."],
      ["send-time", "Select a time."],
    ]);
    expect(progressWords(list)).toBe("Missing: send date, send time");
    expect(nextBlocker(list)).toBe(list[0]);
  });
});

describe("the SMS", () => {
  const textStop = (textBody: string, o: Partial<Parameters<typeof sendBlockers>[0]> = {}) =>
    blockers({ fields: { ...READY, textBody }, ...o }).find(
      (b) => b.kind === "field" && b.section === "SMS"
    );
  const WORDS = "Boats are open this weekend.";

  it("stops nothing when there is none, or when it can go", () => {
    expect(textStop("  ", { smsConnected: false })).toBeUndefined();
    expect(blockers({ fields: { ...READY, textBody: WORDS } })).toEqual([]);
    // Nobody signed up: the email goes without it.
    expect(blockers({ fields: { ...READY, textBody: WORDS }, textRecipients: 0 })).toEqual([]);
  });

  it("says what's wrong with it at its own field, not in the amber block", () => {
    const stop = textStop("Book at https://example.com");
    expect(stop).toEqual({
      kind: "field",
      section: "SMS",
      field: "sms-message",
      what: "SMS not ready",
      missing: false,
      message: "Remove https://example.com. Text messages can only link to kosyachts.com.",
    });
    expect(pageStops([stop!])).toEqual([]);
    expect(inputProblems([stop!], null, true)).toHaveProperty("sms-message");
  });

  it("asks to remove it while SMS isn't connected", () => {
    expect(textStop(WORDS, { smsConnected: false })?.message).toBe(
      "SMS isn't connected yet. Remove the SMS."
    );
  });

  it("stops one whose code ends before the texts may go, if anyone gets it", () => {
    const evening = { later: true, day: "2027-01-04", minutes: 21 * 60 };
    const o = { offer: HOLIDAY, when: evening };
    expect(textStop(WORDS, o)?.message).toMatch(/^HOLIDAY ends on Jan 4, before the SMS is sent\./);
    expect(textStop(WORDS, { ...o, textRecipients: 0 })).toBeUndefined();
    // The email's own problem with the offer is said once, at the offer.
    expect(textStop(WORDS, { ...o, when: { ...evening, day: "2027-01-06" } })).toBeUndefined();
  });
});

describe("the bar", () => {
  const PLANNED = { later: true, day: "2026-12-26", minutes: null };
  const next = (o: Partial<Parameters<typeof sendBlockers>[0]> = {}) => {
    const blocker = nextBlocker(blockers(o));
    return blocker && spots([blocker])[0];
  };
  const progress = (o: Partial<Parameters<typeof sendBlockers>[0]> = {}) =>
    progressWords(blockers(o));

  it("goes through the sections in order, then what's outside them, then the review", () => {
    const everything = { mailingAddress: null, canEditAddress: true, pendingRemovals: 2 };
    expect(next({ ...everything, recipients: 0, when: PLANNED })).toBe("audience");
    expect(next({ ...everything, fields: { ...READY, subject: "" }, when: PLANNED })).toBe(
      "subject"
    );
    expect(next({ ...everything, when: PLANNED })).toBe("send-time");
    expect(next(everything)).toBe("address");
    expect(next({ pendingRemovals: 2 })).toBe("sync");
    expect(next()).toBeNull();
  });

  it("lists the blanks in the sections' order, and leaves what's wrong to where it's said", () => {
    expect(progress()).toBe("All sections complete");
    const fields = { ...READY, subject: "" };
    expect(progress({ fields, when: PLANNED })).toBe("Missing: subject line, send time");
    expect(progress({ fields, mailingAddress: null, pendingRemovals: 2, recipients: 0 })).toBe(
      "Missing: subject line, mailing address"
    );
    expect(progress({ offer: { ...HOLIDAY, status: "TURNED_OFF" } })).toBeNull();
  });

  it("leaves it to the amber block once someone else has sent it", () => {
    const list = blockers({ refused: { error: NOT_A_DRAFT, fieldErrors: null } });
    expect(progressWords(list)).toBeNull();
    expect(pageStops(list)).toEqual(list);
    expect(list.map((b) => (b.kind === "gone" ? fixWords(b) : null))).toEqual(["View campaign"]);
  });
});

describe("where each one shows", () => {
  const list = blockers({
    fields: { ...READY, subject: "", buttonLabel: "Book" },
    mailingAddress: null,
    pendingRemovals: 2,
    offer: { ...HOLIDAY, status: "USED_UP" },
  });

  it("names the first thing a section needs at its title", () => {
    expect(sectionProblem(list, "CONTENT")).toBe("Missing subject line");
    expect(sectionProblem(list, "AUDIENCE")).toBeNull();
    expect(sectionProblem(list, "OFFER")).toBe("Offer unavailable");
  });

  it("leaves blanks to their sections, and the rest to the amber block", () => {
    expect(spots(pageStops(list))).toEqual(["address", "sync", "offer"]);
  });

  it("says each blank under its field once it's asked, and what the amber block says only there", () => {
    expect(inputProblems(list, null, false)).toEqual({});
    expect(inputProblems(list, null, true)).toEqual({
      subject: "Enter a subject line.",
      "button-url": "Enter a button link.",
    });
    const nobody = blockers({ recipients: 0, elsewhere: false });
    expect(spots(pageStops(nobody))).toEqual(["audience"]);
    expect(inputProblems(nobody, null, true)).toEqual({});
  });

  it("says what the server refused under its field right away, unless the amber block does", () => {
    const refused = {
      error: "x",
      fieldErrors: { buttonUrl: ["Links must start with https://"], toString: ["x"] },
    };
    expect(inputProblems(blockers({ refused }), refused, false)).toEqual({
      "button-url": "Links must start with https://",
    });
    const offer = { error: "x", fieldErrors: { offerId: ["This offer can't be used."] } };
    expect(inputProblems(blockers({ refused: offer }), offer, true)).toEqual({});
  });

  it("gives each one a button that says where it goes", () => {
    const words = (o: Partial<Parameters<typeof sendBlockers>[0]>) =>
      blockers(o).flatMap((b) => (b.kind === "field" ? [fixWords(b)] : []));
    expect(words({ offer: { ...HOLIDAY, status: "TURNED_OFF" } })).toEqual(["Change offer"]);
    expect(words({ recipients: 0, elsewhere: false })).toEqual(["Add contacts"]);
    expect(words({ when: { later: true, day: null, minutes: 600 } })).toEqual(["Change schedule"]);
    expect(words({ fields: { ...READY, subject: "" } })).toEqual(["Edit campaign"]);
  });
});

describe("refusedInput", () => {
  it("is the first field the refusal names that the page has", () => {
    const at = (fieldErrors: Record<string, string[]>) => refusedInput({ error: "x", fieldErrors });
    expect(at({ buttonUrl: ["x"] })).toBe("button-url");
    expect(at({ previewText: ["x"], name: ["x"] })).toBe("preview");
    expect(at({ imageUrl: ["x"] })).toBe("image");
    expect(at({ offerId: ["x"] })).toBe("offer");
    expect(at({ textBody: ["x"] })).toBe("sms-message");
    expect(at({ toString: ["x"], name: ["x"] })).toBe("campaign-name");
    expect(at({})).toBeNull();
  });
});
