import "server-only";

/**
 * Crew profile: the trip page's crew picker, and Make crew. Who may be put
 * on a trip is setCrew's check (features/trips/domain/crew-rules). Stop
 * being crew sets the profile INACTIVE inside its use case
 * (queries/profiles.writes.ts).
 */

import { db } from "@/database/client";
import { crewProfiles, users, type crewStatusEnum } from "@/database/schema";
import { and, asc, eq } from "drizzle-orm";
import type { PromoteCrewFormInput } from "@/features/profiles/promote-crew.validation";
import { addUserRole, hasRoleSql, notDeactivatedSql } from "@/features/users/user-access.service";
import { parseRoles, type Role } from "@/shared/lib/auth/permissions";
import { UserFacingError } from "@/shared/lib/errors";

type CrewStatus = (typeof crewStatusEnum.enumValues)[number];

/** Already crew, while they hold the role: Make crew refuses these. */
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
   * Make crew (an admin): the crew role, and the profile ACTIVE, so they show
   * in the trip page's crew picker. Notes left blank keep the notes on file.
   * Refused while they hold the role and the profile is ACTIVE, ON_LEAVE or
   * SUSPENDED.
   *
   * Returns the roles before and after, for the door to log, or null when
   * there's no such user (nothing is written).
   */
  async promoteFromAdmin(
    userId: string,
    data: PromoteCrewFormInput
  ): Promise<{ before: Role[]; after: Role[] } | null> {
    const [login] = await db
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!login) return null;
    const existing = await db.query.crewProfiles.findFirst({
      where: eq(crewProfiles.userId, userId),
      columns: { status: true },
    });
    if (
      existing &&
      NON_PROMOTABLE_CREW_STATUSES.has(existing.status) &&
      parseRoles(login.role).includes("crew")
    ) {
      throw new UserFacingError("This user already has a crew profile.", 409);
    }

    const notes = data.adminNotes?.trim() || null;

    // The role is what opens the crew pages; the profile holds the details.
    const roles = await addUserRole(userId, "crew");
    if (!roles) return null;

    if (!existing) {
      await db.insert(crewProfiles).values({ userId, status: "ACTIVE", adminNotes: notes });
    } else {
      await db
        .update(crewProfiles)
        .set({ status: "ACTIVE", ...(notes ? { adminNotes: notes } : {}), updatedAt: new Date() })
        .where(eq(crewProfiles.userId, userId));
    }
    return roles;
  }
}

export const crewProfileService = new CrewProfileService();
