import "server-only";

/**
 * Crew profile: the trip page's crew picker, and promote-from-admin. Who may
 * be put on a trip is setCrew's check (features/trips/domain/crew-rules).
 */

import { db } from "@/database/client";
import { crewProfiles, users, type crewStatusEnum } from "@/database/schema";
import { and, asc, eq } from "drizzle-orm";
import type { PromoteCrewFormInput } from "@/features/profiles/promote-crew.validation";
import { addUserRole, hasRoleSql, notDeactivatedSql } from "@/features/users/user-access.service";
import type { Role } from "@/shared/lib/auth/permissions";

type CrewStatus = (typeof crewStatusEnum.enumValues)[number];

/** Profiles in these states cannot be overwritten by admin promote (already crew or restricted). */
const NON_PROMOTABLE_CREW_STATUSES = new Set<CrewStatus>(["ACTIVE", "ON_LEAVE", "SUSPENDED"]);

class CrewProfileService {
  /**
   * Crew the trip page's picker offers: an active profile on an active login
   * with the crew role that isn't deactivated, so setCrew takes everyone it
   * lists (crew-rules).
   */
  async getCrewForAssignment() {
    return db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
      })
      .from(crewProfiles)
      .innerJoin(users, eq(crewProfiles.userId, users.id))
      .where(
        and(
          eq(crewProfiles.status, "ACTIVE"),
          eq(users.status, "ACTIVE"),
          hasRoleSql("crew"),
          notDeactivatedSql()
        )
      )
      .orderBy(asc(users.lastName), asc(users.firstName))
      .limit(200);
  }

  /**
   * Create or (re)activate a crew profile from admin promotion.
   * Sets status ACTIVE so the user appears in booking crew assignment.
   * Fails if profile is already ACTIVE, ON_LEAVE, or SUSPENDED.
   */
  /** Returns the roles before and after (null: no such user), for the door to log. */
  async promoteFromAdmin(
    userId: string,
    data: PromoteCrewFormInput
  ): Promise<{ before: Role[]; after: Role[] } | null> {
    const existing = await db.query.crewProfiles.findFirst({
      where: eq(crewProfiles.userId, userId),
    });
    if (existing && NON_PROMOTABLE_CREW_STATUSES.has(existing.status)) {
      throw new Error("This user already has a crew profile.");
    }

    const notes = data.adminNotes?.trim() || null;

    // The role is what opens the crew pages; the profile holds the details.
    const roles = await addUserRole(userId, "crew");

    if (!existing) {
      await db.insert(crewProfiles).values({
        userId,
        status: "ACTIVE",
        adminNotes: notes,
      });
    } else {
      await db
        .update(crewProfiles)
        .set({
          status: "ACTIVE",
          adminNotes: notes,
          updatedAt: new Date(),
        })
        .where(eq(crewProfiles.userId, userId));
    }
    return roles;
  }
}

export const crewProfileService = new CrewProfileService();
