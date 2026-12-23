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
  NEEDS_SUPER_ADMIN,
  nextBlocker,
  nextWords,
  pageStops,
  refusedInput,
  sendBlockers,
  stepProblem,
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
};

const blockers = (o: Partial<Parameters<typeof sendBlockers>[0]> = {}) =>
  sendBlockers({
    fields: READY,
    offer: null,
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
  list.flatMap((b) => (b.kind === "field" ? [[b.field, b.fix]] : []));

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

  it("jumps to the subject, the message and the button's missing half", () => {
    expect(fieldsOf(blockers({ fields: { ...READY, subject: " " } }))).toEqual([
      ["subject", "add a subject"],
    ]);
    expect(fieldsOf(blockers({ fields: { ...READY, heading: "", body: " " } }))).toEqual([
      ["body", "write the email"],
    ]);
    expect(fieldsOf(blockers({ fields: { ...READY, buttonLabel: "Book" } }))).toEqual([
      ["button-url", "add the button's link"],
    ]);
    expect(
      fieldsOf(blockers({ fields: { ...READY, buttonUrl: "https://www.kosyachts.com" } }))
    ).toEqual([["button-label", "add the button's words"]]);
  });

  it("takes the cursor to a gap a starter left", () => {
    const body = "Hi, [add the boat's name] is ready: https://www.kosyachts.com";
    expect(blockers({ fields: { ...READY, body } })).toEqual([
      {
        kind: "field",
        step: "EMAIL",
        field: "body",
        fix: "fill in the gap",
        message: "Fill in the gap: [add the boat's name].",
      },
    ]);
  });

  it("offers Sync for people who still have to come off", () => {
    expect(blockers({ pendingRemovals: 1 })).toEqual([
      {
        kind: "sync",
        message:
          "1 person still has to come off the email service's list. Sync first, so they don't get this.",
      },
    ]);
    expect(blockers({ pendingRemovals: 1200 })[0].message).toMatch(
      /^1,200 people still have to come off/
    );
  });

  it("sends an empty list back to the list picker", () => {
    expect(fieldsOf(blockers({ recipients: 0 }))).toEqual([["audience", "pick another list"]]);
    expect(blockers({ recipients: 0 })[0].message).toBe(emptyAudienceProblem(false));
  });

  it("goes to the Mailing list when no list has anyone", () => {
    expect(blockers({ recipients: 0, elsewhere: false })).toEqual([
      {
        kind: "field",
        step: "WHO",
        field: "audience",
        fix: "add people",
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
        step: "EMAIL",
        field: "offer",
        fix: "add an offer or a button",
        message: NOTHING_TO_PRESS,
      },
    ]);
    expect(blockers({ fields: { ...fields, offerId: HOLIDAY.id }, offer: HOLIDAY })).toEqual([]);
    expect(fieldsOf(blockers({ fields: { ...READY, heading: "", body: "" } }))).toEqual([
      ["body", "write the email"],
    ]);
  });

  it("off the live site, says only test addresses get campaigns", () => {
    const [b] = blockers({ recipients: 0, testAddressesOnly: true });
    expect(b).toMatchObject({ kind: "field", field: "audience", fix: "pick another list" });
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
        step: "EMAIL",
        field: "button-url",
        fix: "fix what didn't save",
        message: "Not saved: Links must start with https://",
      },
    ]);
  });

  it("says to reload the page for a refusal no field can fix", () => {
    const refused = { error: "Campaign not found.", fieldErrors: null };
    expect(blockers({ refused })).toMatchObject([
      { kind: "field", step: null, field: null, fix: "reload the page" },
    ]);
    expect(refusedInput(refused)).toBeNull();
  });

  it("says only that it went out meanwhile, whatever else is missing", () => {
    const list = blockers({
      fields: { ...READY, subject: "" },
      mailingAddress: null,
      refused: { error: NOT_A_DRAFT, fieldErrors: null },
    });
    expect(list).toEqual([
      { kind: "gone", message: `${NOT_A_DRAFT} Your last changes here aren't in it.` },
    ]);
  });

  it("lists every blocker at once, the address first", () => {
    const list = blockers({
      fields: { ...READY, subject: "", buttonLabel: "Book" },
      mailingAddress: null,
      pendingRemovals: 2,
      recipients: 0,
    });
    expect(list.map((b) => (b.kind === "field" ? b.field : b.kind))).toEqual([
      "address",
      "subject",
      "button-url",
      "sync",
      "audience",
    ]);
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
    }).find((b) => b.kind === "field" && b.step === "OFFER");

  it("asks for another offer when the code won't work the day the email goes", () => {
    expect(offerStop({})).toBeUndefined();
    expect(offerStop({ status: "TURNED_OFF" })).toEqual({
      kind: "field",
      step: "OFFER",
      field: "offer",
      fix: "change the offer",
      message: "HOLIDAY is turned off. Pick another offer, or send it without one.",
    });
    const ends = { later: true, day: "2027-01-10", minutes: 600 };
    expect(offerStop({}, ends)?.message).toMatch(/^HOLIDAY ends on Jan 4, before this goes out/);
    // The day is enough to know: its time can still be missing.
    expect(offerStop({}, { ...ends, minutes: null })?.message).toMatch(/^HOLIDAY ends on Jan 4/);
  });

  it("asks for the time of a planned day", () => {
    const when = { later: true, day: "2026-12-26", minutes: null };
    expect(blockers({ when })).toEqual([
      {
        kind: "field",
        step: "WHEN",
        field: "send-time",
        fix: "pick a time",
        message: "Pick a time.",
      },
    ]);
  });
});

describe("the bar's gold button", () => {
  const next = (o: Partial<Parameters<typeof sendBlockers>[0]> = {}) =>
    nextWords(nextBlocker(blockers(o)));

  it("goes through the steps in order, then what's outside them, then the review", () => {
    const planned = { later: true, day: "2026-12-26", minutes: null };
    const everything = { mailingAddress: null, canEditAddress: true, pendingRemovals: 2 };
    expect(next({ ...everything, recipients: 0, when: planned })).toBe("Next: pick another list");
    expect(next({ ...everything, fields: { ...READY, subject: "" }, when: planned })).toBe(
      "Next: add a subject"
    );
    expect(next({ ...everything, when: planned })).toBe("Next: pick a time");
    expect(next(everything)).toBe("Next: add the mailing address");
    expect(next({ pendingRemovals: 2 })).toBe("Next: sync the list");
    expect(next()).toBe("Review and send");
  });

  it("isn't there while all that's left is a super admin's to do", () => {
    expect(next({ mailingAddress: null, canEditAddress: false })).toBeNull();
    expect(next({ mailingAddress: null, fields: { ...READY, subject: "" } })).toBe(
      "Next: add a subject"
    );
  });

  it("shows what went out once someone else has sent it", () => {
    expect(next({ refused: { error: NOT_A_DRAFT, fieldErrors: null } })).toBe("See what went out");
  });
});

describe("where each one shows", () => {
  it("leaves blanks to their steps, and the rest to the orange block", () => {
    const list = blockers({
      fields: { ...READY, subject: "" },
      mailingAddress: null,
      pendingRemovals: 2,
      offer: { ...HOLIDAY, status: "USED_UP" },
    });
    expect(stepProblem(list, "EMAIL")).toBe("Add a subject line.");
    expect(stepProblem(list, "WHO")).toBeNull();
    expect(stepProblem(list, "OFFER")).toMatch(/^HOLIDAY is used up/);
    expect(pageStops(list).map((b) => (b.kind === "field" ? b.field : b.kind))).toEqual([
      "address",
      "sync",
      "offer",
    ]);
  });
});

describe("refusedInput", () => {
  it("is the first field the refusal names that the page has", () => {
    const at = (fieldErrors: Record<string, string[]>) => refusedInput({ error: "x", fieldErrors });
    expect(at({ buttonUrl: ["x"] })).toBe("button-url");
    expect(at({ previewText: ["x"], name: ["x"] })).toBe("preview");
    expect(at({ imageUrl: ["x"] })).toBe("image");
    expect(at({ offerId: ["x"] })).toBe("offer");
    expect(at({ toString: ["x"], name: ["x"] })).toBe("campaign-name");
    expect(at({})).toBeNull();
  });
});
