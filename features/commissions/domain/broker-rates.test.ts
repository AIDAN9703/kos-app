import { describe, expect, it } from "vitest";
import {
  earningsRate,
  notEarning,
  parsePercentToBps,
  RATE_HINT,
  rateLine,
  zelleLine,
} from "./broker-rates";

describe("notEarning", () => {
  it("lets only an outside broker who signs in, and isn't an admin, earn", () => {
    const broker = { isTeam: false, userId: "u-1", loginIsAdmin: false };
    expect(notEarning(broker)).toBeNull();
    expect(notEarning({ ...broker, isTeam: true })).toBe("team");
    expect(notEarning({ ...broker, isTeam: true, loginIsAdmin: true })).toBe("team");
    expect(notEarning({ ...broker, userId: null })).toBe("no-login");
    expect(notEarning({ ...broker, loginIsAdmin: true })).toBe("admin");
  });
});

describe("parsePercentToBps", () => {
  it("reads a percent, with or without the sign", () => {
    expect(parsePercentToBps("10")).toEqual({ ok: true, bps: 1000 });
    expect(parsePercentToBps(" 12.5% ")).toEqual({ ok: true, bps: 1250 });
    expect(parsePercentToBps("0.25")).toEqual({ ok: true, bps: 25 });
  });
  it("takes blank as no default rate", () => {
    expect(parsePercentToBps("")).toEqual({ ok: true, bps: null });
    expect(parsePercentToBps(null)).toEqual({ ok: true, bps: null });
  });
  it("refuses text, too many decimals and over 100%", () => {
    expect(parsePercentToBps("ten").ok).toBe(false);
    expect(parsePercentToBps("12.555").ok).toBe(false);
    expect(parsePercentToBps("101").ok).toBe(false);
    expect(parsePercentToBps("-5").ok).toBe(false);
  });
});

describe("rateLine", () => {
  it("says the rate and Zelle for a broker who earns, and a plain word for one who doesn't", () => {
    expect(rateLine({ rateBps: 1000, notEarning: null })).toBe("10% of the trip price · Paid by Zelle");
    expect(rateLine({ rateBps: null, notEarning: null })).toBe(
      "No rate set · No commission until it has one"
    );
    expect(rateLine({ rateBps: 1000, notEarning: "team" })).toBe("Team · Doesn't earn");
    expect(rateLine({ rateBps: null, notEarning: "no-login" })).toBe("No login · Doesn't earn");
    expect(rateLine({ rateBps: 2000, notEarning: "admin" })).toBe("Admin · Doesn't earn");
  });
});

describe("earningsRate", () => {
  it("gives a broker who earns their rate and Zelle, and the team no rate and no payment words", () => {
    expect(earningsRate({ rateBps: 1500, notEarning: null })).toEqual({
      value: "15%",
      line: "Of the trip price · Paid by Zelle",
    });
    expect(earningsRate({ rateBps: 1500, notEarning: null, zelleContact: "+13055550142" })).toEqual({
      value: "15%",
      line: "Of the trip price · Paid by Zelle to +1 (305) 555-0142",
    });
    expect(earningsRate({ rateBps: 1500, notEarning: null, zelleContact: "pay@broker.test" }).line).toBe(
      "Of the trip price · Paid by Zelle to pay@broker.test"
    );
    expect(earningsRate({ rateBps: null, notEarning: null })).toEqual({
      value: "Not set",
      line: "No commission until it has one",
    });
    for (const why of ["team", "admin"] as const) {
      expect(earningsRate({ rateBps: 1000, notEarning: why })).toEqual({
        value: "None",
        line: "The KOS team doesn't earn commission",
      });
    }
  });
});

describe("zelleLine", () => {
  it("says where their Zelle goes, or just Zelle when KOS has none on file", () => {
    expect(zelleLine(null)).toBe("Paid by Zelle");
    expect(zelleLine("+13055550142")).toBe("Paid by Zelle to +1 (305) 555-0142");
  });
});

describe("RATE_HINT", () => {
  it("says the rate is a share of the trip price (B42)", () => {
    expect(RATE_HINT).toBe("Of the trip price, before tax. A booked trip keeps the rate it was booked at.");
  });
});
