import { describe, expect, it } from "vitest";
import { owedWords, parseMonth } from "./commission-words";

describe("owedWords", () => {
  it("splits what's owed into locked and estimate, and says when nothing is", () => {
    expect(owedWords({ owedCents: 12_000, estimateCents: 8_050 })).toBe(
      "$120.00 locked · $80.50 estimate"
    );
    expect(owedWords({ owedCents: 123_456, estimateCents: 0 })).toBe("$1,234.56 locked");
    expect(owedWords({ owedCents: 0, estimateCents: 5_000 })).toBe("$50.00 estimate");
    expect(owedWords({ owedCents: 0, estimateCents: 0 })).toBe("Nothing owed right now");
  });
});

describe("months", () => {
  it("reads a month from a link", () => {
    expect(parseMonth(["2026-10"])).toBe("2026-10");
    expect(parseMonth("2026-13")).toBeNull();
  });
});
