import { describe, expect, it } from "vitest";
import { gsmSafe, smsLength, STOP_LINE, withStopLine } from "./sms";

describe("withStopLine", () => {
  it("ends a text with how to stop, once", () => {
    const text = withStopLine("Boats are open.\n\n");
    expect(text).toBe(`Boats are open.\n${STOP_LINE}`);
    expect(withStopLine(text)).toBe(text);
    expect(withStopLine(`${text}\n`)).toBe(text);
  });
});

describe("smsLength", () => {
  it("counts messages as carriers bill them: 160 in one, 153 in each of several", () => {
    expect(smsLength("")).toEqual({ characters: 0, messages: 1 });
    expect(smsLength("a".repeat(160))).toEqual({ characters: 160, messages: 1 });
    expect(smsLength("a".repeat(161))).toEqual({ characters: 161, messages: 2 });
    expect(smsLength("a".repeat(306)).messages).toBe(2);
    expect(smsLength("a".repeat(307)).messages).toBe(3);
  });

  it("counts the few characters that take two", () => {
    expect(smsLength("[€]")).toEqual({ characters: 6, messages: 1 });
    expect(smsLength(`${"a".repeat(159)}€`).messages).toBe(2);
    expect(smsLength("ñ é @ $")).toEqual({ characters: 7, messages: 1 });
  });

  it("drops to 70 and 67 for the whole text once one character is outside the alphabet", () => {
    expect(smsLength(`${"a".repeat(69)}—`)).toEqual({ characters: 70, messages: 1 });
    expect(smsLength(`${"a".repeat(70)}—`)).toEqual({ characters: 71, messages: 2 });
    expect(smsLength(`${"a".repeat(134)}—`).messages).toBe(3);
    // An emoji is two characters to a carrier.
    expect(smsLength("🚤")).toEqual({ characters: 2, messages: 1 });
  });
});

describe("gsmSafe", () => {
  it("swaps the typing that would make a text cost double", () => {
    const typed = "Miami · “Azimut 60” – it’s ready… 10:00\u202fAM";
    expect(gsmSafe(typed)).toBe('Miami, "Azimut 60" - it\'s ready... 10:00 AM');
    expect(smsLength(gsmSafe(typed)).characters).toBe(gsmSafe(typed).length);
  });
});
