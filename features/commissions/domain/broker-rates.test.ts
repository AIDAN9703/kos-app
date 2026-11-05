import { describe, expect, it } from "vitest";
import { earningsRate, notEarning, rateLine } from "./broker-rates";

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

describe("rateLine", () => {
  it("says the rate and Zelle for a broker who earns, and a plain word for one who doesn't", () => {
    expect(rateLine({ rateBps: 1000, notEarning: null })).toBe("10% · Outside · Paid by Zelle");
    expect(rateLine({ rateBps: null, notEarning: null })).toBe(
      "No rate set · Outside · No commission until it has one"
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
      line: "Paid by Zelle",
    });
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
