import type { captainStatusEnum, crewStatusEnum } from "@/database/schema";

type CaptainStatus = (typeof captainStatusEnum.enumValues)[number];
type CrewStatus = (typeof crewStatusEnum.enumValues)[number];

/**
 * Whether the ⋯ menu offers Make a captain. Without the captain role (never
 * made one, or stopped), always: saving makes the profile ACTIVE again and
 * keeps the license on file. With the role, only while the profile is
 * missing, INACTIVE or PENDING (a PENDING profile is activated).
 * `hasRole` left out reads the status alone.
 */
export function canPromoteToCaptain(
  status: CaptainStatus | null | undefined,
  hasRole = true
): boolean {
  return !hasRole || status == null || status === "INACTIVE" || status === "PENDING";
}

/** Make crew, by the same rule as Make a captain. */
export function canPromoteToCrew(status: CrewStatus | null | undefined, hasRole = true): boolean {
  return !hasRole || status == null || status === "INACTIVE" || status === "PENDING";
}
