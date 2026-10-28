import "server-only";

import { insuranceLinkFlow } from "@/features/media/use-cases";
import { mayAddPhotosTo } from "@/features/owner-listing/listing.data";
import { AccessDenied } from "@/shared/lib/errors";
import { assertSignedIn, can } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";

/**
 * The boat's insurance policy (PORTALS 4.2, 9.8): a private file, opened by a
 * signed link that expires in minutes. Admins (boat:edit), and the people in
 * the boat's owner account; nobody else, and never by its stored URL.
 */
export async function insuranceDocumentLink(boatId: string): Promise<string> {
  const me = await assertSignedIn("Sign in to open the policy.");
  if (!isUuid(boatId)) throw new AccessDenied("That boat doesn't exist.", 404);
  if (!can(me, { boat: ["edit"] }) && !(await mayAddPhotosTo(me.id, boatId))) throw new AccessDenied();
  const link = await insuranceLinkFlow(boatId);
  if (!link) throw new AccessDenied("No policy has been uploaded.", 404);
  return link;
}
