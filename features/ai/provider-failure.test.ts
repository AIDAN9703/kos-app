import { APICallError, RetryError } from "ai";
import { describe, expect, it } from "vitest";
import { endedShort, providerFailure } from "./provider-failure";

const answered = (statusCode?: number) =>
  new APICallError({
    message: "x",
    url: "https://example.com",
    requestBodyValues: {},
    statusCode,
  });

describe("providerFailure", () => {
  it.each([
    [429, "BUSY"],
    [529, "BUSY"],
    [400, "FAILED"],
    [401, "FAILED"],
    [402, "FAILED"],
    [403, "FAILED"],
    [408, "TIMED_OUT"],
    [504, "TIMED_OUT"],
    [500, "UNUSABLE"],
    [503, "UNUSABLE"],
  ])("reads a %i as %s", (status, outcome) => {
    expect(providerFailure(answered(status))).toEqual({ outcome, status });
  });

  it("reads our own time limit and a lost connection as too slow: the work may be done", () => {
    const timeout = new DOMException("x", "TimeoutError");
    expect(providerFailure(timeout)).toEqual({ outcome: "TIMED_OUT", status: null });
    expect(providerFailure(answered())).toEqual({ outcome: "TIMED_OUT", status: null });
  });

  it("looks through the SDK's own retries", () => {
    const error = new RetryError({
      message: "x",
      reason: "maxRetriesExceeded",
      errors: [answered(500), answered(529)],
    });
    expect(providerFailure(error)).toEqual({ outcome: "BUSY", status: 529 });
  });

  it("calls anything else unusable", () => {
    expect(providerFailure("x")).toEqual({ outcome: "UNUSABLE", status: null });
  });
});

describe("endedShort", () => {
  it.each([
    ["stop", null],
    ["content-filter", "REFUSED"],
    ["length", "CUT_OFF"],
    ["tool-calls", "CUT_OFF"],
    ["error", "UNUSABLE"],
    [undefined, "UNUSABLE"],
  ] as const)("reads %s as %s", (finishReason, outcome) => {
    expect(endedShort(finishReason)).toBe(outcome);
  });
});
