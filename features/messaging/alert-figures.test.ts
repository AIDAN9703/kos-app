import { describe, expect, it } from "vitest";
import { figuresSentence, hasAmount, withoutAmounts } from "./alert-figures";
import type { TeamAlert } from "./alerts";

const clean: TeamAlert = {
  kind: "not_confirmed",
  subject: "KOS-1042 isn't confirmed yet",
  heading: "Trip not confirmed",
  lines: [
    { label: "Trip", value: "KOS-1042" },
    { label: "Guests", value: "6" },
    { label: "Empty", value: null },
  ],
  note: "Every boat needs the owner's OK and a captain.",
  tripId: "trip-1",
};

describe("hasAmount", () => {
  it("finds a dollar figure as the app writes one", () => {
    for (const text of ["$1,040.00", "-$500.00", "−$320.00", "+$2,140.00", "paid $80", "$ 5"]) {
      expect(hasAmount(text), text).toBe(true);
    }
  });

  it("leaves dates, counts, trip numbers and a bare dollar sign alone", () => {
    for (const text of [
      "KOS-1042",
      "Sat, Nov 7 · 10:00 AM",
      "6 guests",
      "US$",
      "$",
      null,
      undefined,
    ]) {
      expect(hasAmount(text), String(text)).toBe(false);
    }
  });
});

describe("withoutAmounts", () => {
  it("gives an alert with no amount back as it is", () => {
    expect(withoutAmounts(clean)).toBe(clean);
  });

  it("drops a line that is only a figure and says where the figures are", () => {
    const out = withoutAmounts({
      ...clean,
      lines: [
        ...clean.lines,
        { label: "Amount", value: "$1,040.00" },
        { label: "Net", value: "$80 → $95" },
      ],
    });
    expect(out.lines).toEqual(clean.lines);
    expect(out.figures).toBe("trip");
    expect(out).toMatchObject({ subject: clean.subject, heading: clean.heading, note: clean.note });
  });

  it("writes 'an amount' for one in a subject, heading, note or sentence", () => {
    const out = withoutAmounts({
      ...clean,
      subject: "Owner overpaid by $250.00",
      heading: "Maria paid $1,040.00",
      lines: [{ label: "Message", value: "Our budget is about $3,000" }],
      note: "Settle the $250.00 with the owner.",
    });
    expect(out).toMatchObject({
      subject: "Owner overpaid by an amount",
      heading: "Maria paid an amount",
      lines: [{ label: "Message", value: "Our budget is about an amount" }],
      note: "Settle the an amount with the owner.",
    });
    expect(JSON.stringify(out)).not.toMatch(/\$\s?\d/);
  });

  it("keeps the place an alert named, else its trip's, its lead's or admin", () => {
    const amount = { label: "Amount", value: "$10.00" };
    expect(withoutAmounts({ ...clean, lines: [amount], figures: "owner" }).figures).toBe("owner");
    const lead = { ...clean, tripId: undefined, inquiryId: "inq-1", lines: [amount] };
    expect(withoutAmounts(lead).figures).toBe("lead");
    expect(withoutAmounts({ ...lead, inquiryId: undefined }).figures).toBe("admin");
  });

  it("is the same run twice (it runs when sent and again when rendered)", () => {
    const once = withoutAmounts({ ...clean, heading: "Paid $5.00" });
    expect(withoutAmounts(once)).toBe(once);
  });
});

describe("figuresSentence", () => {
  it("names the page to open, in plain words", () => {
    expect(figuresSentence("trip")).toBe("Open the trip to see the figures.");
    expect(figuresSentence("owner")).toBe("Open the owner's page to see the figures.");
    expect(figuresSentence("admin")).toBe("Open it in admin to see the figures.");
  });
});
