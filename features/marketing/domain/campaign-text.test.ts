import { describe, expect, it } from "vitest";
import type { CampaignEmailOffer } from "@/features/marketing/lib/campaign-email";
import { smsLength } from "@/shared/domain/sms";
import {
  campaignText,
  campaignTextState,
  inTextHours,
  textClosesAt,
  textCostCents,
  textDueAt,
  textProblem,
  textValidSeconds,
} from "./campaign-text";

const HOLIDAY: CampaignEmailOffer = {
  code: "HOLIDAY",
  gives: "10% off the charter",
  bookBy: "Mon, Jan 4",
};
const LINK = "https://www.kosyachts.com/offer/HOLIDAY";
const STOP = "Reply STOP to opt out.";

describe("campaignText", () => {
  it("says who it's from, the message, the offer with its link, and how to stop", () => {
    expect(campaignText(" Boats are open this weekend. ", HOLIDAY)).toBe(
      [
        "KOS Yachts: Boats are open this weekend.",
        "Use code HOLIDAY by Mon, Jan 4.",
        LINK,
        STOP,
      ].join("\n")
    );
    expect(campaignText("Boats are open.", null)).toBe(`KOS Yachts: Boats are open.\n${STOP}`);
    expect(campaignText("Boats are open.", { ...HOLIDAY, bookBy: null })).toContain(
      "\nUse code HOLIDAY.\n"
    );
  });

  it("says nothing twice that was typed", () => {
    expect(campaignText("KOS Yachts has boats open.", null)).toBe(
      `KOS Yachts has boats open.\n${STOP}`
    );
    expect(campaignText("Use holiday for 10% off.", HOLIDAY)).toBe(
      `KOS Yachts: Use holiday for 10% off.\n${LINK}\n${STOP}`
    );
    // Part of another word isn't the code.
    expect(campaignText("Happy holidays.", HOLIDAY)).toContain("Use code HOLIDAY");
    expect(campaignText(`Book: ${LINK}`, HOLIDAY).match(/\/offer\//g)).toHaveLength(1);
    expect(campaignText(`Boats are open.\n${STOP}`, null).match(/STOP/g)).toHaveLength(1);
  });

  it("keeps a message with curly quotes in the cheap alphabet", () => {
    const text = campaignText("It’s “open” – come out…", HOLIDAY);
    expect(text).toContain('KOS Yachts: It\'s "open" - come out...');
    expect(smsLength(text).characters).toBe(text.length);
  });
});

describe("textProblem", () => {
  it("stops nothing for a blank message or a good one", () => {
    expect(textProblem("  ", HOLIDAY)).toBeNull();
    expect(textProblem("Boats are open this weekend.", HOLIDAY)).toBeNull();
  });

  it("asks for the placeholder a starter left", () => {
    expect(textProblem("Meet [add the boat's name].", null)).toBe(
      "Replace the placeholder [add the boat's name]."
    );
  });

  it("takes only our own links, however they're typed", () => {
    for (const ours of [
      "Book at https://www.kosyachts.com/boats/search?guests=8.",
      "Book at kosyachts.com.",
      "Boats (kosyachts.com), all weekend",
      "Reply here or write to contact@kosyachts.com, any time.",
    ]) {
      expect(textProblem(ours, null)).toBeNull();
    }
    for (const [words, link] of [
      ["Book at https://bit.ly/abc", "https://bit.ly/abc"],
      ["See www.example.com.", "www.example.com"],
      ["See example.com/kosyachts.com!", "example.com/kosyachts.com"],
      ["See kosyachts.com.example.net", "kosyachts.com.example.net"],
      ["See https://notkosyachts.com", "https://notkosyachts.com"],
    ]) {
      expect(textProblem(words, null)).toBe(
        `Remove ${link}. Text messages can only link to kosyachts.com.`
      );
    }
    // A price or a time isn't a link.
    expect(textProblem("From $1,200.50, 10 a.m. to 2 p.m.", null)).toBeNull();
  });

  it("leaves alcohol out, but not words that only start like it", () => {
    for (const [words, drink] of [
      ["Open bar included.", "Open bar"],
      ["Sunset and rosé on board", "rosé"],
      ["Champagne for two", "Champagne"],
    ]) {
      expect(textProblem(words, null)).toBe(
        `Remove "${drink}". Carriers block text messages that mention alcohol.`
      );
    }
    expect(textProblem("Drum up a crew for the rumba night.", null)).toBeNull();
  });

  it("asks for a shorter one past two messages, the offer and the STOP line counted", () => {
    // 306 characters are two messages; the name, the breaks and the STOP line take 35.
    const fits = "a".repeat(306 - "KOS Yachts: ".length - `\n${STOP}`.length);
    expect(textProblem(fits, null)).toBeNull();
    expect(textProblem(`${fits}a`, null)).toBe("Shorten the message.");
    expect(textProblem(fits, HOLIDAY)).toBe("Shorten the message.");
  });
});

/** A moment in Miami, in winter unless it says so. */
const at = (day: string, time: string, zone = "-05:00") => new Date(`${day}T${time}:00${zone}`);

describe("when texts go", () => {
  it("is with the email in the afternoon, and at noon for a morning one", () => {
    const afternoon = at("2026-12-23", "15:20");
    expect(textDueAt(afternoon)).toEqual(afternoon);
    expect(textDueAt(at("2026-12-23", "09:00"))).toEqual(at("2026-12-23", "12:00"));
    expect(textDueAt(at("2026-12-23", "18:59"))).toEqual(at("2026-12-23", "18:59"));
  });

  it("is the next day after 7 PM, and never before 2 PM on a Sunday", () => {
    expect(textDueAt(at("2026-12-23", "19:00"))).toEqual(at("2026-12-24", "12:00"));
    // December 27 is a Sunday.
    expect(textDueAt(at("2026-12-26", "21:00"))).toEqual(at("2026-12-27", "14:00"));
    expect(textDueAt(at("2026-12-27", "12:30"))).toEqual(at("2026-12-27", "14:00"));
    expect(textDueAt(at("2026-12-27", "20:30"))).toEqual(at("2026-12-28", "12:00"));
  });

  it("keeps Miami's noon the day the clocks change", () => {
    // Sunday, March 14, 2027: 2 AM becomes 3 AM.
    expect(textDueAt(at("2027-03-13", "21:00"))).toEqual(at("2027-03-14", "14:00", "-04:00"));
    expect(textClosesAt(at("2027-03-14", "14:00", "-04:00"))).toEqual(
      at("2027-03-14", "20:00", "-04:00")
    );
  });

  it("ends at 8 PM on the day they were due", () => {
    expect(textClosesAt(at("2026-12-23", "12:00"))).toEqual(at("2026-12-23", "20:00"));
    expect(inTextHours(at("2026-12-23", "11:59"))).toBe(false);
    expect(inTextHours(at("2026-12-23", "12:00"))).toBe(true);
    expect(inTextHours(at("2026-12-23", "19:59"))).toBe(true);
    expect(inTextHours(at("2026-12-23", "20:00"))).toBe(false);
    expect(inTextHours(at("2026-12-27", "13:59"))).toBe(false);
    expect(inTextHours(at("2026-12-27", "14:00"))).toBe(true);
  });

  it("gives Twilio until closing time, 4 hours at most, and nothing in the last minutes", () => {
    const closes = at("2026-12-23", "20:00");
    const left = (time: string) => textValidSeconds(at("2026-12-23", time), closes);
    expect(left("12:00")).toBe(4 * 3600);
    expect(left("17:00")).toBe(3 * 3600);
    expect(left("19:45")).toBe(15 * 60);
    expect(left("19:46")).toBeNull();
    expect(left("21:00")).toBeNull();
  });
});

describe("where a campaign's texts stand", () => {
  const now = at("2026-12-23", "13:00");
  const due = at("2026-12-23", "12:00");
  const state = (
    c: Partial<Parameters<typeof campaignTextState>[0]>,
    cancelled = false,
    when = now
  ) =>
    campaignTextState(
      { textRecipientCount: 40, textDueAt: due, textFinishedAt: null, ...c },
      cancelled,
      when
    );

  it("goes from scheduled to sending to sent, or cancelled", () => {
    expect(state({}, false, at("2026-12-23", "09:00"))).toBe("SCHEDULED");
    expect(state({})).toBe("SENDING");
    expect(state({ textFinishedAt: now })).toBe("SENT");
    expect(state({ textFinishedAt: now }, true)).toBe("CANCELLED");
  });

  it("wasn't sent when nobody could get it, or the email never went", () => {
    expect(state({ textRecipientCount: 0, textDueAt: null })).toBe("NOT_SENT");
    expect(state({ textDueAt: null })).toBe("NOT_SENT");
  });
});

describe("what it costs", () => {
  it("is per message and person, rounded up to a cent", () => {
    expect(textCostCents("a", 0)).toBe(0);
    expect(textCostCents("a", 1)).toBe(2);
    expect(textCostCents("a", 100)).toBe(130);
    expect(textCostCents("a".repeat(161), 100)).toBe(260);
  });
});
