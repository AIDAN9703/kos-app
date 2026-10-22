import { describe, expect, it } from "vitest";
import { formatTripRef, parseTripRef } from "./trip-ref";

describe("formatTripRef", () => {
  it("prefixes the number", () => {
    expect(formatTripRef(1042)).toBe("KOS-1042");
    expect(formatTripRef(1)).toBe("KOS-1");
  });

  it("refuses what isn't a trip number", () => {
    expect(() => formatTripRef(0)).toThrow(RangeError);
    expect(() => formatTripRef(-5)).toThrow(RangeError);
    expect(() => formatTripRef(10.5)).toThrow(RangeError);
  });
});

describe("parseTripRef", () => {
  it.each([
    ["KOS-1042", 1042],
    ["kos-1042", 1042],
    ["KOS 1042", 1042],
    ["KOS1042", 1042],
    ["  KOS-1042  ", 1042],
    ["KOS-01042", 1042],
  ])("reads %s", (text, n) => {
    expect(parseTripRef(text)).toBe(n);
  });

  it.each(["1042", "KOS-", "KOS--1042", "KOS-10a", "ABC-1042", "KOS-0", "KOS-99999999999", ""])(
    "rejects %s",
    (text) => {
      expect(parseTripRef(text)).toBeNull();
    }
  );

  it("reads back what formatTripRef wrote", () => {
    expect(parseTripRef(formatTripRef(2_147_483_647))).toBe(2_147_483_647);
  });
});
