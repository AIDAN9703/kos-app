import { describe, expect, it } from "vitest";
import { approvalToSave, instantBookApprovalError } from "./owner-approval";

describe("owner approval (PORTALS 7.1)", () => {
  it("saves a KOS fleet boat as pre-approved, whatever was picked", () => {
    expect(approvalToSave(true, "ASK")).toBe("PRE_APPROVED");
    expect(approvalToSave(true, "PRE_APPROVED")).toBe("PRE_APPROVED");
  });

  it("saves an owner's boat as staff chose", () => {
    expect(approvalToSave(false, "ASK")).toBe("ASK");
    expect(approvalToSave(false, "PRE_APPROVED")).toBe("PRE_APPROVED");
  });

  it("refuses Instant Book on a boat that asks, and only that", () => {
    expect(instantBookApprovalError({ instantBook: true, ownerApproval: "ASK" })).toMatch(/pre-approved/);
    expect(instantBookApprovalError({ instantBook: true, ownerApproval: "PRE_APPROVED" })).toBeNull();
    expect(instantBookApprovalError({ instantBook: false, ownerApproval: "ASK" })).toBeNull();
    expect(instantBookApprovalError({ instantBook: false, ownerApproval: "PRE_APPROVED" })).toBeNull();
  });
});
