import "server-only";

/**
 * Captain profile: assignment lists, admin entity table, and promote-from-admin.
 */

import { db } from "@/database/client";
import { captainProfiles, users, type captainStatusEnum } from "@/database/schema";
import { and, asc, eq } from "drizzle-orm";
import type { PromoteCaptainFormInput } from "@/features/profiles/promote-captain.validation";
import { addUserRole, notDeactivatedSql } from "@/features/users/user-access.service";
import type { Role } from "@/shared/lib/auth/permissions";
import { UserFacingError } from "@/shared/lib/errors";

type CaptainStatus = (typeof captainStatusEnum.enumValues)[number];

/** Profiles in these states cannot be overwritten by admin promote (already captain or restricted). */
const NON_PROMOTABLE_CAPTAIN_STATUSES = new Set<CaptainStatus>(["ACTIVE", "ON_LEAVE", "SUSPENDED"]);

class CaptainProfileService {
  /** Captains available for booking assignment (active profile + active user). */
  async getCaptainsForAssignment() {
    return db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
      })
      .from(captainProfiles)
      .innerJoin(users, eq(captainProfiles.userId, users.id))
      .where(
        and(eq(captainProfiles.status, "ACTIVE"), eq(users.status, "ACTIVE"), notDeactivatedSql())
      )
      .orderBy(asc(users.lastName), asc(users.firstName))
      .limit(200);
  }

  /** May this person be put on a trip as captain? (an active captain profile) */
  async isAssignable(userId: string): Promise<boolean> {
    const [row] = await db
      .select({ id: users.id })
      .from(captainProfiles)
      .innerJoin(users, eq(captainProfiles.userId, users.id))
      .where(
        and(
          eq(users.id, userId),
          eq(captainProfiles.status, "ACTIVE"),
          eq(users.status, "ACTIVE"), notDeactivatedSql()
        )
      )
      .limit(1);
    return row != null;
  }

  /**
   * Create or (re)activate a captain profile from admin promotion (with compliance fields).
   * Sets status ACTIVE, verified by the admin, so the user appears in booking captain
   * assignment. Re-promoting a PENDING or INACTIVE captain activates them; a field left
   * blank keeps what's on file. Fails if profile is already ACTIVE, ON_LEAVE, or SUSPENDED.
   */
  /** Returns the roles before and after (null: no such user), for the door to log. */
  async promoteFromAdmin(
    userId: string,
    data: PromoteCaptainFormInput,
    adminId: string
  ): Promise<{ before: Role[]; after: Role[] } | null> {
    const existing = await db.query.captainProfiles.findFirst({
      where: eq(captainProfiles.userId, userId),
    });
    if (existing && NON_PROMOTABLE_CAPTAIN_STATUSES.has(existing.status)) {
      throw new UserFacingError("This user already has a captain profile.", 409);
    }

    const expiryRaw = data.licenseExpiry?.trim();
    let licenseExpiry: Date | null = null;
    if (expiryRaw) {
      const d = new Date(expiryRaw);
      if (!Number.isNaN(d.getTime())) {
        licenseExpiry = d;
      }
    }

    const now = new Date();
    const payload = {
      uscgLicensed: data.uscgLicensed || (existing?.uscgLicensed ?? false),
      licenseType: data.licenseType?.trim() || existing?.licenseType || null,
      licenseNumber: data.licenseNumber?.trim() || existing?.licenseNumber || null,
      licenseExpiry: licenseExpiry ?? existing?.licenseExpiry ?? null,
      emergencyContactName: data.emergencyContactName?.trim() || existing?.emergencyContactName || null,
      emergencyContactPhone: data.emergencyContactPhone?.trim() || existing?.emergencyContactPhone || null,
      yearsExperience: data.yearsExperience ?? existing?.yearsExperience ?? null,
      city: data.city?.trim() || existing?.city || null,
      state: data.state?.trim() || existing?.state || null,
      zip: data.zip?.trim() || existing?.zip || null,
      adminNotes: data.adminNotes?.trim() || existing?.adminNotes || null,
      // An admin promoting someone is the verification.
      status: "ACTIVE" as const,
      verifiedAt: now,
      verifiedByUserId: adminId,
      updatedAt: now,
    };

    // The role is what opens the captain pages; the profile holds the details.
    const roles = await addUserRole(userId, "captain");

    if (!existing) {
      await db.insert(captainProfiles).values({ userId, ...payload });
    } else {
      await db
        .update(captainProfiles)
        .set(payload)
        .where(eq(captainProfiles.userId, userId));
    }
    return roles;
  }
}

export const captainProfileService = new CaptainProfileService();
