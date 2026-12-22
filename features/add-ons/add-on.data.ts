import "server-only";

import { addOnFor, catalogSaveFor } from "@/features/add-ons/add-on-costs";
import { addOnService } from "@/features/add-ons/add-on.service";
import type {
  AddOn,
  AddOnListItem,
  PaginatedAddOnsResponse,
} from "@/features/add-ons/add-on.types";
import { createAddOnSchema, updateAddOnSchema } from "@/features/add-ons/add-on.validation";
import { EDIT_MARGIN, EDIT_RATES, SEE_ECONOMICS } from "@/shared/lib/auth/money-access";
import type { PermissionRequest } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { UserFacingError } from "@/shared/lib/errors";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";

/**
 * Add-ons data layer (admins, boat:edit): the catalog of extras boats can
 * offer. What a customer picks is priced from the boat's own offer list
 * (features/trips/use-cases/trip-pricing.ts), never from the browser.
 * What an add-on costs KOS and its vendor are blank, in every list and every
 * action's answer, for a viewer without trip:view-economics, and change only
 * with boat:edit-rates by someone who sees them (EDIT_MARGIN). Its guest
 * price is the rate card: it changes only with boat:edit-rates (EDIT_RATES).
 * Anyone else's save leaves what they may not change as it is, and a new
 * add-on of theirs starts with no price or cost. Deleting one needs
 * boat:delete (DELETE_ADD_ON: admins and super admins), as deleting a boat
 * does: boats that offer it lose it. Anyone with boat:edit (Operations too)
 * can switch one off instead (Active).
 */

/** Deleting a catalog add-on: boat:delete, as a boat. */
const DELETE_ADD_ON: PermissionRequest = { boat: ["delete"] };

/** What this viewer's add-on saves may change (catalogSaveFor). */
const moneyEdits = (me: SessionUser) => ({
  prices: can(me, EDIT_RATES),
  costs: can(me, EDIT_MARGIN),
});

export async function listAddOns(
  filters?: Parameters<typeof addOnService.getAllAddOns>[0]
): Promise<PaginatedAddOnsResponse> {
  const me = await assertCan({ boat: ["edit"] });
  const page = await addOnService.getAllAddOns(filters);
  const economics = can(me, SEE_ECONOMICS);
  return {
    ...page,
    addOns: page.addOns.map((a) => addOnFor(a, economics)),
    canEditCosts: can(me, EDIT_MARGIN),
    canEditPrices: can(me, EDIT_RATES),
    canDelete: can(me, DELETE_ADD_ON),
  };
}

/** Catalog entries a boat can offer (the boat form). */
export async function listActiveAddOns(): Promise<AddOnListItem[]> {
  const me = await assertCan({ boat: ["edit"] });
  const economics = can(me, SEE_ECONOMICS);
  return (await addOnService.getActiveAddOns()).map((a) => addOnFor(a, economics));
}

export async function createAddOn(raw: unknown): Promise<AddOn> {
  const me = await assertCan({ boat: ["edit"] });
  const input = catalogSaveFor(createAddOnSchema.parse(raw), moneyEdits(me));
  return addOnFor(await addOnService.createAddOn(input), can(me, SEE_ECONOMICS));
}

export async function updateAddOn(id: string, raw: unknown): Promise<AddOn> {
  const me = await assertCan({ boat: ["edit"] });
  if (!isUuid(id)) throw new UserFacingError("Add-on not found", 404);
  const input = catalogSaveFor(updateAddOnSchema.parse(raw), moneyEdits(me));
  return addOnFor(await addOnService.updateAddOn(id, input), can(me, SEE_ECONOMICS));
}

export async function deleteAddOn(id: string): Promise<void> {
  await assertCan(DELETE_ADD_ON);
  if (!isUuid(id)) throw new UserFacingError("Add-on not found", 404);
  await addOnService.deleteAddOn(id);
}
