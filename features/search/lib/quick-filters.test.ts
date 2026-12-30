import { describe, expect, it } from "vitest";
import { LENGTH_PRESETS, PRICE_PRESETS, presetFor } from "./quick-filters";

describe("the ready-made ranges", () => {
  it("are found by their two ends, an open end being null", () => {
    expect(presetFor(LENGTH_PRESETS, 40, 60)?.label).toBe("40 to 60 ft");
    expect(presetFor(LENGTH_PRESETS, 80, null)?.label).toBe("80 ft and up");
    expect(presetFor(PRICE_PRESETS, null, 1500)?.label).toBe("Under $1,500");
  });

  it("take a bottom end of 0 as open, and any other range as none of them", () => {
    expect(presetFor(PRICE_PRESETS, 0, 1500)?.label).toBe("Under $1,500");
    expect(presetFor(LENGTH_PRESETS, 35, 70)).toBeUndefined();
    expect(presetFor(LENGTH_PRESETS, null, null)).toBeUndefined();
  });

  it("run on from one to the next with no gap", () => {
    for (const presets of [LENGTH_PRESETS, PRICE_PRESETS]) {
      expect(presets[0].min).toBeNull();
      expect(presets.at(-1)!.max).toBeNull();
      presets.slice(1).forEach((preset, i) => expect(preset.min).toBe(presets[i].max));
    }
  });
});
