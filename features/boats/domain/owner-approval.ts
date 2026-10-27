import type { OwnerApproval } from "@/shared/domain/values";

/** What a missing or unknown choice says, wherever it's asked for. */
export const OWNER_APPROVAL_REQUIRED = "Pick Ask before each booking or Pre-approved.";

/** The two choices, as staff and owners read them (PORTALS 7.1, 9.8). */
export const OWNER_APPROVAL_CHOICES: { value: OwnerApproval; label: string }[] = [
  { value: "ASK", label: "Ask before each booking" },
  { value: "PRE_APPROVED", label: "Pre-approved" },
];

/**
 * What a boat's owner_approval is saved as. A KOS fleet boat is always
 * pre-approved (nobody confirms with themselves, and 0091 set them so); any
 * other boat takes the choice staff made, which has no default.
 */
export function approvalToSave(ownerIsHouse: boolean, picked: OwnerApproval): OwnerApproval {
  return ownerIsHouse ? "PRE_APPROVED" : picked;
}

/**
 * Every Instant Book boat is pre-approved (PORTALS 7.1, the
 * boat_instant_book_pre_approved check). The message for the field that
 * would break it, or null when the pair is fine.
 */
export function instantBookApprovalError(boat: {
  instantBook: boolean;
  ownerApproval: OwnerApproval;
}): string | null {
  if (!boat.instantBook || boat.ownerApproval === "PRE_APPROVED") return null;
  return "Instant Book books without asking, so its owner has to be pre-approved. Turn Instant Book off first, or keep Pre-approved.";
}
