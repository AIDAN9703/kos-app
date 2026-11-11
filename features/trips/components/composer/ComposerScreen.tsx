import { redirect } from "next/navigation";
import { parseSlotLength } from "@/features/availability/domain/slot";
import { getRegionChoices } from "@/features/settings/regions.data";
import { UserFacingError } from "@/shared/lib/errors";
import type { StaffPortal } from "../../staff-portal";
import { getComposerData } from "../../trip.data";
import { getAssignChoices } from "../../trips-board.data";
import { oneParam, pageError } from "@/shared/lib/utils/page-errors";
import { withSlotParams } from "./composer-state";
import { TripComposer } from "./TripComposer";

type Params = Record<string, string | string[] | undefined>;

/** A whole number of guests from 1 to 1000, or null. */
function guestsParam(value: string | undefined): number | null {
  const n = value && /^\d{1,4}$/.test(value) ? Number(value) : NaN;
  return n >= 1 && n <= 1000 ? n : null;
}

/** An ISO moment, or null. */
function startParam(value: string | undefined): Date | null {
  const at = value ? new Date(value) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
}

/**
 * The New trip or lead door, /admin/trips/new and /brokers/trips/new
 * (PORTALS 9.4). ?leadId= builds the trip from a lead (?inquiryId= still
 * works; a lead that already became a trip opens that trip); ?customerId=
 * starts from a person; ?boatId= with ?start= (and ?length=, ?guests=) from
 * the Calendar or Free boats; ?date= from a day. Params that aren't valid
 * are ignored. `portal` is the route's: under /brokers it's a broker's
 * composer, and its back arrow and the trip it saves stay there.
 */
export async function ComposerScreen({
  params,
  portal,
  path,
}: {
  params: Params;
  portal: StaffPortal;
  path: string;
}) {
  const query = {
    inquiryId: oneParam(params.leadId) ?? oneParam(params.inquiryId),
    customerId: oneParam(params.customerId),
    boatId: oneParam(params.boatId),
    date: oneParam(params.date),
  };
  const data = await getComposerData(query, portal)
    .catch((error: unknown) => {
      // A bad param (400) starts a blank trip rather than failing the page.
      if (error instanceof UserFacingError && error.status === 400 && !query.inquiryId) {
        return getComposerData({}, portal);
      }
      throw error;
    })
    .catch(pageError(path));
  if (data.inquiry?.convertedTripId)
    redirect(`${data.viewer.basePath}/${data.inquiry.convertedTripId}`);
  const [assign, regions] = await Promise.all([
    data.viewer.canAssign ? getAssignChoices() : Promise.resolve(null),
    getRegionChoices(),
  ]);
  const prefilled = withSlotParams(data, {
    start: startParam(oneParam(params.start)),
    length: parseSlotLength(oneParam(params.length)),
    guests: guestsParam(oneParam(params.guests)),
  });
  return <TripComposer data={prefilled} assign={assign} regions={regions} />;
}
