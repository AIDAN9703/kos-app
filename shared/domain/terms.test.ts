import { describe, expect, it } from "vitest";
import { TERMS_VERSION, termsEffectiveLabel } from "./terms";

describe("the terms version", () => {
  it("is a date, said as the terms page says it", () => {
    expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(termsEffectiveLabel("2025-05-22")).toBe("5/22/25");
    expect(termsEffectiveLabel("2026-11-03")).toBe("11/3/26");
  });
});
