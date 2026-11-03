import { NextRequest, NextResponse } from "next/server";
import { toApiMe } from "@/features/profile/me-api";
import { meUpdateSchema } from "@/features/profile/me-api.validation";
import { getMyAccount, updateMyAccount } from "@/features/profile/profile.data";
import { listMyTrips } from "@/features/trips/my-trips.data";
import { InvalidFields, invalidFieldsFrom } from "@/shared/lib/errors";
import { apiError, apiErrorWithFields } from "@/shared/lib/utils/api-helpers";

/**
 * The signed-in person, for the KOS Yachts app (docs/MOBILE.md). The app sends
 * its Better Auth session cookie; the profile and trip doors read the person
 * from it, never from the request, so nobody reaches another account. Signed
 * out is a 401.
 */

/** GET /api/v1/me: what /profile shows: the account, KOS Points, trip stats, the next trip. */
export async function GET() {
  try {
    return await me();
  } catch (error) {
    return apiErrorWithFields(error, "Couldn't load your profile.");
  }
}

/** PATCH /api/v1/me: change name, phone, city or about you, as /profile/settings does. Returns the person after. */
export async function PATCH(request: NextRequest) {
  try {
    const body: unknown = await request.json().catch(() => null);
    const parsed = meUpdateSchema.safeParse(body);
    if (!parsed.success) {
      // A refusal of the whole change ("Nothing to change.") is the message, not a field's.
      const { formErrors } = parsed.error.flatten();
      const invalid = invalidFieldsFrom(parsed.error);
      throw formErrors.length
        ? new InvalidFields(invalid.fieldErrors, formErrors.join(" "))
        : invalid;
    }
    await updateMyAccount(parsed.data);
    return await me();
  } catch (error) {
    return apiErrorWithFields(error, "Couldn't save your profile.");
  }
}

async function me() {
  const [account, trips] = await Promise.all([getMyAccount(), listMyTrips()]);
  if (!account) return apiError("Account not found.", 404);
  return NextResponse.json(toApiMe(account, trips));
}
