import "server-only";

import type { BoatDetail } from "@/features/boats/boat.types";
import { getBoatShowcase as loadShowcase } from "@/features/boats/showcase/boat-showcase.service";
import { assertCan } from "@/shared/lib/utils/auth-utils";

/** The boat page's calendar and money picture: admins (boat:edit), like the boat detail. */
export async function getBoatShowcase(boat: Pick<BoatDetail, "id" | "timezone" | "cleaningFeeCents" | "rates">) {
  await assertCan({ boat: ["edit"] });
  return loadShowcase(boat);
}
