import { describe, expect, it } from "vitest";
import { offerEndsAt, offerStartsAt } from "../../domain/offer-rules";
import type { OfferListItem } from "../../offer.types";
import {
  daysWords,
  dealFigure,
  hurryWords,
  minimumWords,
  offerGroup,
  siteLine,
  siteWords,
  turnedOnWords,
  usedPercent,
  usedWords,
  whoWords,
} from "./offer-words";

const NOW = new Date("2026-12-22T17:00:00Z"); // noon in Miami

const holiday: OfferListItem = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Holiday 2026",
  code: "HOLIDAY",
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
  openTo: "ANYONE",
  pickedCount: 0,
  startsAt: offerStartsAt("2026-12-20"),
  endsAt: offerEndsAt("2027-01-04"),
  maxUses: null,
  showOnSite: true,
  status: "LIVE",
  used: 0,
  booked: 0,
};

describe("the ticket's words", () => {
  it("says the deal as one large figure", () => {
    expect(dealFigure(holiday)).toBe("10%");
    expect(dealFigure({ percentBps: 750, amountCents: null })).toBe("7.5%");
    expect(dealFigure({ percentBps: null, amountCents: 20000 })).toBe("$200");
    expect(dealFigure({ percentBps: null, amountCents: null })).toBeNull();
  });

  it("says who it's for, and the smallest charter", () => {
    expect(whoWords(holiday)).toBe("Anyone, once each");
    expect(whoWords({ openTo: "FIRST_BOOKING", pickedCount: 0 })).toBe("First booking only");
    expect(whoWords({ openTo: "PICKED", pickedCount: 1 })).toBe("1 picked guest");
    expect(whoWords({ openTo: "PICKED", pickedCount: 14 })).toBe("14 picked guests");
    expect(minimumWords(200000)).toBe("Charters of $2,000 or more");
    expect(minimumWords(null)).toBeNull();
  });

  it("says its days by where it stands", () => {
    expect(daysWords(holiday, NOW)).toBe("Book by Jan 4");
    expect(daysWords({ ...holiday, endsAt: null }, NOW)).toBe("No last day");
    expect(daysWords({ ...holiday, status: "TURNED_OFF" }, NOW)).toBe("Turned off");
    expect(daysWords({ ...holiday, status: "USED_UP" }, NOW)).toBe("All used up");
    const soon = {
      ...holiday,
      status: "COMING_UP" as const,
      startsAt: offerStartsAt("2026-12-26"),
    };
    expect(daysWords(soon, NOW)).toBe("Starts Dec 26, book by Jan 4");
    expect(daysWords({ ...soon, endsAt: null }, NOW)).toBe("Starts Dec 26");
    const over = { ...holiday, status: "ENDED" as const, endsAt: offerEndsAt("2026-12-21") };
    expect(daysWords(over, NOW)).toBe("Ended Dec 21");
  });

  it("puts every status under one of the three pills", () => {
    expect(offerGroup("LIVE")).toBe("live");
    expect(offerGroup("COMING_UP")).toBe("soon");
    for (const status of ["ENDED", "USED_UP", "TURNED_OFF"] as const) {
      expect(offerGroup(status)).toBe("over");
    }
  });
});

describe("the counts", () => {
  it("counts against the limit when there is one", () => {
    expect(usedWords({ used: 9, maxUses: 50 })).toBe("9 of 50 used");
    expect(usedWords({ used: 0, maxUses: 50 })).toBe("0 of 50 used");
    expect(usedWords({ used: 1200, maxUses: null })).toBe("1,200 used");
    expect(usedWords({ used: 0, maxUses: null })).toBe("Not used yet");
  });

  it("fills the bar no further than full: a reopened trip can go past the limit", () => {
    expect(usedPercent({ used: 9, maxUses: 50 })).toBe(18);
    expect(usedPercent({ used: 6, maxUses: 5 })).toBe(100);
    expect(usedPercent({ used: 6, maxUses: null })).toBeNull();
  });
});

describe("the orange chip", () => {
  it("speaks up when few are left, or the last day is today or tomorrow", () => {
    expect(hurryWords(holiday, NOW)).toBeNull();
    expect(hurryWords({ ...holiday, maxUses: 20, used: 18 }, NOW)).toBe("2 left");
    expect(hurryWords({ ...holiday, maxUses: 20, used: 16 }, NOW)).toBeNull();
    expect(hurryWords({ ...holiday, endsAt: offerEndsAt("2026-12-22") }, NOW)).toBe("Last day");
    expect(hurryWords({ ...holiday, endsAt: offerEndsAt("2026-12-23") }, NOW)).toBe(
      "Ends tomorrow"
    );
    expect(hurryWords({ ...holiday, endsAt: offerEndsAt("2026-12-24") }, NOW)).toBeNull();
  });

  it("stays quiet on a small limit nobody has used, and on an offer that isn't live", () => {
    expect(hurryWords({ ...holiday, maxUses: 2 }, NOW)).toBeNull();
    expect(hurryWords({ ...holiday, status: "USED_UP", maxUses: 2, used: 2 }, NOW)).toBeNull();
  });
});

describe("the website", () => {
  it("shows a live offer's line, says when a coming one starts, and nothing once it's over", () => {
    expect(siteWords(holiday, NOW)).toBe("Shown");
    expect(siteLine(holiday, NOW)).toBe("HOLIDAY: 10% off your charter. Book by Jan 4.");
    const soon = {
      ...holiday,
      status: "COMING_UP" as const,
      startsAt: offerStartsAt("2026-12-26"),
    };
    expect(siteWords(soon, NOW)).toBe("Shown from Dec 26");
    for (const o of [
      { ...holiday, showOnSite: false },
      { ...holiday, status: "TURNED_OFF" as const },
    ]) {
      expect(siteWords(o, NOW)).toBe("Not shown");
      expect(siteLine(o, NOW)).toBeNull();
    }
  });
});

describe("turning one on again", () => {
  it("says what still keeps it from working", () => {
    const said = (o: Partial<OfferListItem>) => turnedOnWords({ ...holiday, ...o }, NOW);
    expect(said({})).toBe("HOLIDAY is on");
    expect(said({ endsAt: offerEndsAt("2026-12-20") })).toBe(
      "HOLIDAY is on, but its last day was Dec 20"
    );
    expect(said({ maxUses: 5, used: 5 })).toBe("HOLIDAY is on, but it's used up");
    expect(said({ startsAt: offerStartsAt("2026-12-26") })).toBe(
      "HOLIDAY is on, and starts Dec 26"
    );
  });
});
