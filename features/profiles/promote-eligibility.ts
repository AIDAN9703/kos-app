import type { CaptainStatus, CrewStatus } from "@/database/types";

export function canPromoteToCaptain(
  status: CaptainStatus | null | undefined
): boolean {
  // PENDING: promote used to leave captains PENDING; promoting again activates them for assignment.
  return status == null || status === "INACTIVE" || status === "PENDING";
}

export function canPromoteToCrew(status: CrewStatus | null | undefined): boolean {
  // PENDING: legacy promote used PENDING; allow again so admin can activate for assignment.
  return status == null || status === "INACTIVE" || status === "PENDING";
}
