import "server-only";

/**
 * Captain profile: Make a captain, and the person page's detail edits.
 * Who may be put on a trip as captain is assignCaptain's check
 * (features/trips/domain/crew-rules). Stop being a captain sets the profile
 * INACTIVE inside its use case (queries/profiles.writes.ts).
 */

import { db } from "@/database/client";
import { captainProfiles, users, type captainStatusEnum } from "@/database/schema";
import { eq } from "drizzle-orm";
import type { CaptainDetailsPatch } from "@/features/profiles/captain-details.validation";
import { licenseExpiryAt } from "@/features/profiles/captain-license";
import type { PromoteCaptainFormInput } from "@/features/profiles/promote-captain.validation";
import { addUserRole } from "@/features/users/user-access.service";
import { parseRoles, type Role } from "@/shared/lib/auth/permissions";
import { UserFacingError } from "@/shared/lib/errors";

type CaptainStatus = (typeof captainStatusEnum.enumValues)[number];

/** Already a captain, while they hold the role: Make a captain refuses these. */
const NON_PROMOTABLE_CAPTAIN_STATUSES = new Set<CaptainStatus>(["ACTIVE", "ON_LEAVE", "SUSPENDED"]);

class CaptainProfileService {
  /**
   * Make a captain (an admin): the captain role, and the profile ACTIVE,
   * verified by the admin, so they show in the trip page's Captain picker.
   * It asks only for notes (left blank, the notes on file stay); the license
   * is added in Captain details, and one on file from before (someone
   * stopped and made a captain again) is kept. Refused while they hold the
   * role and the profile is ACTIVE, ON_LEAVE or SUSPENDED.
   *
   * Returns the roles before and after, for the door to log, or null when
   * there's no such user (nothing is written).
   */
  async promoteFromAdmin(
    userId: string,
    data: PromoteCaptainFormInput,
    adminId: string
  ): Promise<{ before: Role[]; after: Role[] } | null> {
    const [login] = await db
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!login) return null;
    const existing = await db.query.captainProfiles.findFirst({
      where: eq(captainProfiles.userId, userId),
      columns: { status: true },
    });
    if (
      existing &&
      NON_PROMOTABLE_CAPTAIN_STATUSES.has(existing.status) &&
      parseRoles(login.role).includes("captain")
    ) {
      throw new UserFacingError("This user already has a captain profile.", 409);
    }

    const now = new Date();
    const notes = data.adminNotes?.trim() || null;
    const payload = {
      // An admin making someone a captain is the verification.
      status: "ACTIVE" as const,
      verifiedAt: now,
      verifiedByUserId: adminId,
      updatedAt: now,
    };

    // The role is what opens the captain pages; the profile holds the details.
    const roles = await addUserRole(userId, "captain");
    if (!roles) return null;

    if (!existing) {
      await db.insert(captainProfiles).values({ userId, ...payload, adminNotes: notes });
    } else {
      await db
        .update(captainProfiles)
        .set({ ...payload, ...(notes ? { adminNotes: notes } : {}) })
        .where(eq(captainProfiles.userId, userId));
    }
    return roles;
  }

  /**
   * Change a captain's details, one row of the person page at a time: only
   * the fields in `patch` change (null clears one). Works on any captain
   * profile, active or not; "Make a captain" stays the way to activate one.
   */
  async updateDetails(userId: string, patch: CaptainDetailsPatch): Promise<void> {
    const { licenseExpiry, ...rest } = patch;
    const [row] = await db
      .update(captainProfiles)
      .set({
        ...rest,
        ...(licenseExpiry !== undefined
          ? { licenseExpiry: licenseExpiry === null ? null : licenseExpiryAt(licenseExpiry) }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(captainProfiles.userId, userId))
      .returning({ userId: captainProfiles.userId });
    if (!row)
      throw new UserFacingError(
        "They don't have a captain profile yet: make them a captain first.",
        404
      );
  }
}

export const captainProfileService = new CaptainProfileService();
