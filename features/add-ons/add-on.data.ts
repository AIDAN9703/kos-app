import "server-only";

import { addOnFor, catalogSaveFor } from "@/features/add-ons/add-on-costs";
import { addOnService } from "@/features/add-ons/add-on.service";
import type {
  AddOn,
  AddOnListItem,
  PaginatedAddOnsResponse,
} from "@/features/add-ons/add-on.types";
import { createAddOnSchema, updateAddOnSchema } from "@/features/add-ons/add-on.validation";
import { EDIT_MARGIN, SEE_ECONOMICS } from "@/shared/lib/auth/money-access";
import { UserFacingError } from "@/shared/lib/errors";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";

/**
 * Add-ons data layer (admins, boat:edit): the catalog of extras boats can
 * offer. What a customer picks is priced from the boat's own offer list
 * (features/trips/use-cases/trip-pricing.ts), never from the browser.
 * What an add-on costs KOS and its vendor are blank, in every list and every
 * action's answer, for a viewer without trip:view-economics, and change only
 * with boat:edit-rates by someone who sees them (EDIT_MARGIN): anyone else's
 * save leaves them as they are.
 */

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
  const input = catalogSaveFor(createAddOnSchema.parse(raw), can(me, EDIT_MARGIN));
  return addOnFor(await addOnService.createAddOn(input), can(me, SEE_ECONOMICS));
}

export async function updateAddOn(id: string, raw: unknown): Promise<AddOn> {
  const me = await assertCan({ boat: ["edit"] });
  if (!isUuid(id)) throw new UserFacingError("Add-on not found", 404);
  const input = catalogSaveFor(updateAddOnSchema.parse(raw), can(me, EDIT_MARGIN));
  return addOnFor(await addOnService.updateAddOn(id, input), can(me, SEE_ECONOMICS));
}

export async function deleteAddOn(id: string): Promise<void> {
  await assertCan({ boat: ["edit"] });
  if (!isUuid(id)) throw new UserFacingError("Add-on not found", 404);
  await addOnService.deleteAddOn(id);
}
