/** What one boat still needs before the trip is Confirmed (rule 6.3). */
export interface ConfirmationGap {
  tripBoatId: string;
  missing: ("OWNER_OK" | "CAPTAIN")[];
}

/**
 * For each boat still on the trip: the owner's OK and a captain. Dropped
 * boats need neither. Boats with nothing missing are left out.
 */
export function confirmationGaps(
  boats: readonly {
    tripBoatId: string;
    removedAt: Date | null;
    ownerConfirmedAt: Date | null;
    captainUserId: string | null;
  }[]
): ConfirmationGap[] {
  const gaps: ConfirmationGap[] = [];
  for (const b of boats) {
    if (b.removedAt !== null) continue;
    const missing: ConfirmationGap["missing"] = [];
    if (b.ownerConfirmedAt === null) missing.push("OWNER_OK");
    if (b.captainUserId === null) missing.push("CAPTAIN");
    if (missing.length > 0) gaps.push({ tripBoatId: b.tripBoatId, missing });
  }
  return gaps;
}

/** Every boat has its owner's OK and a captain. */
export function readyToConfirm(gaps: readonly ConfirmationGap[]): boolean {
  return gaps.length === 0;
}
