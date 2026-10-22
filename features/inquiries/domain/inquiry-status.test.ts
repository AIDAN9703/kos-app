import { describe, expect, it } from "vitest";
import { INQUIRY_STATUSES, type InquiryStatus } from "@/shared/domain/values";
import { StageError } from "@/shared/lib/errors";
import { assertInquiryMove, replyDueAt } from "./inquiry-status";

const ALLOWED: Record<InquiryStatus, InquiryStatus[]> = {
  NEW: ["REPLIED", "CONVERTED", "CLOSED"],
  REPLIED: ["CONVERTED", "CLOSED"],
  CONVERTED: [],
  CLOSED: ["NEW"],
};

describe("assertInquiryMove", () => {
  for (const from of INQUIRY_STATUSES) {
    for (const to of INQUIRY_STATUSES) {
      const allowed = ALLOWED[from].includes(to);
      it(`${from} → ${to} is ${allowed ? "allowed" : "refused"}`, () => {
        if (allowed) expect(() => assertInquiryMove(from, to)).not.toThrow();
        else expect(() => assertInquiryMove(from, to)).toThrow(StageError);
      });
    }
  }

  it("explains each refusal", () => {
    expect(() => assertInquiryMove("CONVERTED", "CLOSED")).toThrow(
      "This inquiry became a trip: it can't change."
    );
    expect(() => assertInquiryMove("CLOSED", "REPLIED")).toThrow(
      "This inquiry is Closed: reopen it first."
    );
    expect(() => assertInquiryMove("REPLIED", "NEW")).toThrow(
      "A Replied inquiry can't move to New."
    );
  });
});

describe("replyDueAt", () => {
  it("is 24 hours after the inquiry came in", () => {
    expect(replyDueAt(new Date("2026-07-01T12:00:00Z"))).toEqual(new Date("2026-07-02T12:00:00Z"));
  });
});
