import { describe, expect, it } from "vitest";
import { zelleToSendCents, type ZelleLineFacts } from "./zelle";

function line(over: Partial<ZelleLineFacts> = {}): ZelleLineFacts {
  return {
    payable: true,
    autoPaid: false,
    isHouse: false,
    hold: null,
    position: { uncoveredCents: 185000 },
    ...over,
  };
}

describe("zelleToSendCents", () => {
  it("is what isn't on its way yet, once the trip is over and nothing holds it", () => {
    expect(zelleToSendCents(line())).toBe(185000);
  });

  it("is nothing the daily run pays, KOS fleet's, before the trip is over, or while held", () => {
    expect(zelleToSendCents(line({ autoPaid: true }))).toBe(0);
    expect(zelleToSendCents(line({ isHouse: true }))).toBe(0);
    expect(zelleToSendCents(line({ payable: false }))).toBe(0);
    expect(zelleToSendCents(line({ hold: "CANCELLED_AWAITING_DECISION" }))).toBe(0);
  });

  it("is never negative", () => {
    expect(zelleToSendCents(line({ position: { uncoveredCents: -500 } }))).toBe(0);
    expect(zelleToSendCents(line({ position: { uncoveredCents: 0 } }))).toBe(0);
  });
});
