import type { captainStatusEnum, crewStatusEnum } from "@/database/schema";

type CaptainStatus = (typeof captainStatusEnum.enumValues)[number];
type CrewStatus = (typeof crewStatusEnum.enumValues)[number];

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
