import { describe, expect, it } from "vitest";
import { csvAmount, csvText } from "./csv";

describe("CSV cells", () => {
  it("writes amounts a spreadsheet reads", () => {
    expect(csvAmount(333_808)).toBe("3338.08");
    expect(csvAmount(-1_200)).toBe("-12.00");
    expect(csvAmount(5)).toBe("0.05");
  });

  it("quotes text with commas or quotes, and never lets a cell run as a formula", () => {
    expect(csvText("Kismet, Night Owl")).toBe('"Kismet, Night Owl"');
    expect(csvText('Ben "B" Carter')).toBe('"Ben ""B"" Carter"');
    expect(csvText("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvText("-1")).toBe("'-1");
  });
});
