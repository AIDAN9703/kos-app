import { describe, expect, it } from "vitest";
import { offerEndsAt, offerStartsAt } from "../../domain/offer-rules";
import type { OfferListItem } from "../../offer.types";
import {
  activatedWords,
  datesWords,
  daysWords,
  dealFigure,
  discountWords,
  eligibilityWords,
  hurryWords,
  limitWords,
  minimumWords,
  offerGroup,
  siteLine,
  siteWords,
  termLines,
  timeLeftWords,
  usedPercent,
  usedWords,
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
const soon: OfferListItem = {
  ...holiday,
  status: "COMING_UP",
  startsAt: offerStartsAt("2026-12-26"),
};

describe("the terms", () => {
  it("says the discount as one figure", () => {
    expect(dealFigure(holiday)).toBe("10%");
    expect(dealFigure({ percentBps: 750, amountCents: null })).toBe("7.5%");
    expect(dealFigure({ percentBps: null, amountCents: 20000 })).toBe("$200");
    expect(dealFigure({ percentBps: null, amountCents: null })).toBeNull();
  });

  it("says what the discount comes off, and nothing before there is one", () => {
    expect(discountWords(holiday)).toBe("10% off the charter price");
    expect(discountWords({ percentBps: null, amountCents: 20000 })).toBe(
      "$200 off the charter price"
    );
    expect(discountWords({ percentBps: null, amountCents: null })).toBeNull();
  });

  it("says who is eligible, the minimum charter and the usage limit", () => {
    expect(eligibilityWords(holiday)).toBe("All customers");
    expect(eligibilityWords({ openTo: "FIRST_BOOKING", pickedCount: 0 })).toBe(
      "New customers only"
    );
    expect(eligibilityWords({ openTo: "PICKED", pickedCount: 0 })).toBe("Specific customers");
    expect(eligibilityWords({ openTo: "PICKED", pickedCount: 14 })).toBe("Specific customers (14)");
    expect(minimumWords(200000)).toBe("Charters of $2,000 or more");
    expect(minimumWords(null)).toBeNull();
    expect(limitWords(null)).toBe("Unlimited uses, one per customer");
    expect(limitWords(1)).toBe("1 use, one per customer");
    expect(limitWords(50)).toBe("50 uses, one per customer");
  });

  it("says its dates by where it stands", () => {
    expect(daysWords(holiday, NOW)).toBe("Ends Jan 4");
    expect(daysWords({ ...holiday, endsAt: null }, NOW)).toBe("No end date");
    expect(daysWords({ ...holiday, status: "TURNED_OFF" }, NOW)).toBe("Deactivated");
    expect(daysWords({ ...holiday, status: "USED_UP" }, NOW)).toBe("Limit reached");
    expect(daysWords(soon, NOW)).toBe("Starts Dec 26, ends Jan 4");
    expect(daysWords({ ...soon, endsAt: null }, NOW)).toBe("Starts Dec 26");
    const over = { ...holiday, status: "ENDED" as const, endsAt: offerEndsAt("2026-12-21") };
    expect(daysWords(over, NOW)).toBe("Expired Dec 21");
    expect(datesWords(over, NOW)).toBe("Dec 20–Dec 21");
    expect(datesWords({ ...holiday, endsAt: null }, NOW)).toBe("From Dec 20");
  });

  it("puts every status under one of the three pills", () => {
    expect(offerGroup("LIVE")).toBe("live");
    expect(offerGroup("COMING_UP")).toBe("soon");
    for (const status of ["ENDED", "USED_UP", "TURNED_OFF"] as const) {
      expect(offerGroup(status)).toBe("over");
    }
  });
});

describe("the Summary's lines", () => {
  const draft = { ...holiday, limitMissing: false };

  it("says each term as it will apply", () => {
    expect(termLines(draft, NOW)).toEqual([
      "All customers",
      "Active Dec 20–Jan 4",
      "Unlimited uses, one per customer",
      "Shown on website",
    ]);
    const amount = { percentBps: null, amountCents: 20000, minCharterCents: 200000 };
    expect(
      termLines({ ...draft, ...amount, endsAt: null, maxUses: 50, showOnSite: false }, NOW)
    ).toEqual([
      "Charters of $2,000 or more",
      "All customers",
      "Active from Dec 20, no end date",
      "50 uses, one per customer",
      "Not shown on website",
    ]);
  });

  it("never calls a missing limit unlimited", () => {
    const lines = termLines({ ...draft, limitMissing: true }, NOW);
    expect(lines).toContain("One use per customer");
    expect(lines.join()).not.toContain("Unlimited");
  });
});

describe("the counts", () => {
  it("counts against the limit when there is one", () => {
    expect(usedWords({ used: 9, maxUses: 50 })).toBe("9 of 50");
    expect(usedWords({ used: 0, maxUses: 50 })).toBe("0 of 50");
    expect(usedWords({ used: 1200, maxUses: null })).toBe("1,200");
    expect(usedWords({ used: 0, maxUses: null })).toBe("0");
  });

  it("fills the bar no further than full: a reopened trip can go past the limit", () => {
    expect(usedPercent({ used: 9, maxUses: 50 })).toBe(18);
    expect(usedPercent({ used: 6, maxUses: 5 })).toBe(100);
    expect(usedPercent({ used: 6, maxUses: null })).toBeNull();
  });
});

describe("the amber line", () => {
  it("speaks up when few are left, or it ends today or tomorrow", () => {
    expect(hurryWords(holiday, NOW)).toBeNull();
    expect(hurryWords({ ...holiday, maxUses: 20, used: 18 }, NOW)).toBe("2 remaining");
    expect(hurryWords({ ...holiday, maxUses: 20, used: 16 }, NOW)).toBeNull();
    expect(hurryWords({ ...holiday, endsAt: offerEndsAt("2026-12-22") }, NOW)).toBe("Ends today");
    expect(hurryWords({ ...holiday, endsAt: offerEndsAt("2026-12-23") }, NOW)).toBe(
      "Ends tomorrow"
    );
    expect(hurryWords({ ...holiday, endsAt: offerEndsAt("2026-12-24") }, NOW)).toBeNull();
  });

  it("stays quiet on a small limit nobody has used, and on an offer that isn't active", () => {
    expect(hurryWords({ ...holiday, maxUses: 2 }, NOW)).toBeNull();
    expect(hurryWords({ ...holiday, status: "USED_UP", maxUses: 2, used: 2 }, NOW)).toBeNull();
  });
});

describe("the time left", () => {
  it("counts the days to its end, or says when it starts", () => {
    const ends = (day: string) => timeLeftWords({ ...holiday, endsAt: offerEndsAt(day) }, NOW);
    expect(ends("2027-01-04")).toBe("13 days left");
    expect(ends("2026-12-23")).toBe("1 day left");
    expect(ends("2026-12-22")).toBe("Ends today");
    expect(timeLeftWords(soon, NOW)).toBe("Starts Dec 26");
    expect(timeLeftWords({ ...holiday, endsAt: null }, NOW)).toBeNull();
    expect(timeLeftWords({ ...holiday, status: "TURNED_OFF" }, NOW)).toBeNull();
  });
});

describe("the website", () => {
  it("shows an active offer's line, says when a scheduled one starts, and nothing once it's over", () => {
    expect(siteWords(holiday, NOW)).toBe("Shown");
    expect(siteLine(holiday, NOW)).toBe("HOLIDAY: 10% off your charter. Book by Jan 4.");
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

describe("activating one again", () => {
  it("says what still keeps it from working", () => {
    const said = (o: Partial<OfferListItem>) => activatedWords({ ...holiday, ...o }, NOW);
    expect(said({})).toBe("HOLIDAY activated");
    expect(said({ endsAt: offerEndsAt("2026-12-20") })).toBe(
      "HOLIDAY activated, but it expired Dec 20"
    );
    expect(said({ maxUses: 5, used: 5 })).toBe("HOLIDAY activated, but its usage limit is reached");
    expect(said({ startsAt: offerStartsAt("2026-12-26") })).toBe(
      "HOLIDAY activated, starting Dec 26"
    );
  });
});
