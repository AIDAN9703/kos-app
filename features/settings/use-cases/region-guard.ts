import type { Queryable } from "@/database/client";
import { regionClosedMessage, type RegionNewRecord } from "@/features/settings/domain/regions";
import { getRegionStates } from "@/features/settings/queries/regions.reads";
import type { RegionId } from "@/shared/domain/values";
import { InvalidFields, RuleError } from "@/shared/lib/errors";

/**
 * A switched-off region refuses new trips, leads and boats (Settings >
 * Regions); records already there are untouched. Called where each is
 * created, and where a boat moves into a region. A trip's region comes from
 * its boats, so it fails as a rule (RuleError); a lead's or a boat's is a
 * picked field (InvalidFields on regionId). Read with the caller's `q`: the
 * use case's tx, or a door's db.
 */
export async function assertRegionTakesNew(
  q: Queryable,
  regionIds: RegionId | null | undefined | readonly (RegionId | null)[],
  what: RegionNewRecord,
  audience: "staff" | "public"
): Promise<void> {
  const list: readonly (RegionId | null | undefined)[] =
    typeof regionIds === "string" || regionIds == null ? [regionIds] : regionIds;
  const ids = list.filter((id): id is RegionId => typeof id === "string");
  if (ids.length === 0) return;
  const states = await getRegionStates(q, ids);
  for (const id of ids) {
    const message = regionClosedMessage(states.get(id) ?? null, what, audience);
    if (!message) continue;
    if (what === "trips") throw new RuleError([{ code: "REGION_OFF", message, hard: true }]);
    throw new InvalidFields({ regionId: [message] }, message);
  }
}
