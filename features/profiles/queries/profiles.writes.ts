import { eq, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { captainProfiles, crewProfiles } from "@/database/schema";
import type { CaptainStatus } from "@/database/types";
import type { Job } from "../end-job.validation";

/**
 * Captain and crew profile writes inside a use case's transaction. The
 * profiles feature owns `captain_profile` and `crew_profile` (ARCHITECTURE
 * 1.4); Make a captain, Make crew and Captain details write through the kept
 * services (captain-profile.service.ts, crew-profile.service.ts).
 */

/**
 * Sets a captain's or crew member's profile status; the license, notes and
 * everything else stay. False when they have no such profile.
 */
export async function setJobStatus(
  tx: Tx,
  userId: string,
  job: Job,
  // Both enums hold the same values (PENDING, ACTIVE, INACTIVE, ON_LEAVE, SUSPENDED).
  status: CaptainStatus
): Promise<boolean> {
  if (job === "captain") {
    const rows = await tx
      .update(captainProfiles)
      .set({ status, updatedAt: sql`now()` })
      .where(eq(captainProfiles.userId, userId))
      .returning({ userId: captainProfiles.userId });
    return rows.length > 0;
  }
  const rows = await tx
    .update(crewProfiles)
    .set({ status, updatedAt: sql`now()` })
    .where(eq(crewProfiles.userId, userId))
    .returning({ userId: crewProfiles.userId });
  return rows.length > 0;
}
