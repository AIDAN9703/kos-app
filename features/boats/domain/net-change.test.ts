import { describe, expect, it } from "vitest";
import { netChangeWords } from "./net-change";

const change = {
  added: false,
  netBefore: 40_000,
  guestBefore: 50_000,
  guestAfter: 52_500,
  guestKept: false,
};

describe("an owner's rate change in the team's notice", () => {
  it("says what moved without any amount", () => {
    expect(netChangeWords(change)).toBe("Net changed · guest price moved with the net");
    expect(netChangeWords({ ...change, guestAfter: 50_000 })).toBe(
      "Net changed · guest price unchanged"
    );
    expect(netChangeWords({ ...change, netBefore: null })).toBe(
      "Net set · guest price moved with the net"
    );
  });

  it("names a new rate, and a guest price staff set by hand", () => {
    expect(netChangeWords({ ...change, added: true, netBefore: null, guestBefore: null })).toBe(
      "New rate · guest price from the net"
    );
    expect(netChangeWords({ ...change, guestKept: true, guestAfter: 50_000 })).toBe(
      "Net changed · guest price kept (set by staff): check the margin"
    );
  });

  it("never writes a figure", () => {
    for (const c of [change, { ...change, added: true }, { ...change, guestKept: true }]) {
      expect(netChangeWords(c)).not.toMatch(/\$|\d/);
    }
  });
});
