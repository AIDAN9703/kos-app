import "server-only";

/**
 * Captain profile: promote-from-admin, and the person page's detail edits.
 * Who may be put on a trip as captain is assignCaptain's check
 * (features/trips/domain/crew-rules).
 */

import { db } from "@/database/client";
import { captainProfiles, type captainStatusEnum } from "@/database/schema";
import { eq } from "drizzle-orm";
import type { CaptainDetailsPatch } from "@/features/profiles/captain-details.validation";
import { licenseExpiryAt } from "@/features/profiles/captain-license";
import type { PromoteCaptainFormInput } from "@/features/profiles/promote-captain.validation";
import { addUserRole } from "@/features/users/user-access.service";
import type { Role } from "@/shared/lib/auth/permissions";
import { UserFacingError } from "@/shared/lib/errors";

type CaptainStatus = (typeof captainStatusEnum.enumValues)[number];

/** Profiles in these states cannot be overwritten by admin promote (already captain or restricted). */
const NON_PROMOTABLE_CAPTAIN_STATUSES = new Set<CaptainStatus>(["ACTIVE", "ON_LEAVE", "SUSPENDED"]);

class CaptainProfileService {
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

    // A calendar day (the schema checked it), stored so it reads as that day in every region.
    const expiryDay = data.licenseExpiry?.trim();
    const licenseExpiry = expiryDay ? licenseExpiryAt(expiryDay) : null;

    const now = new Date();
    const payload = {
      uscgLicensed: data.uscgLicensed || (existing?.uscgLicensed ?? false),
      licenseType: data.licenseType?.trim() || existing?.licenseType || null,
      licenseNumber: data.licenseNumber?.trim() || existing?.licenseNumber || null,
      licenseExpiry: licenseExpiry ?? existing?.licenseExpiry ?? null,
      emergencyContactName:
        data.emergencyContactName?.trim() || existing?.emergencyContactName || null,
      emergencyContactPhone:
        data.emergencyContactPhone?.trim() || existing?.emergencyContactPhone || null,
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
      await db.update(captainProfiles).set(payload).where(eq(captainProfiles.userId, userId));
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
