import { redirect } from "next/navigation";
import { UserFacingError } from "@/shared/lib/errors";
import { getComposerData } from "../../trip.data";
import { getAssignableStaff } from "../../trips-board.data";
import { oneParam, pageError } from "../trip-page/page-errors";
import { TripComposer } from "./TripComposer";

type Params = Record<string, string | string[] | undefined>;

/**
 * The composer for /admin/trips/new and /brokers/trips/new. ?inquiryId=
 * converts an inquiry (one that already became a trip opens that trip);
 * ?customerId=, ?boatId= and ?date= start it from the calendar or a
 * customer. Params that aren't valid are ignored.
 */
export async function ComposerScreen({ params, path }: { params: Params; path: string }) {
  const query = {
    inquiryId: oneParam(params.inquiryId),
    customerId: oneParam(params.customerId),
    boatId: oneParam(params.boatId),
    date: oneParam(params.date),
  };
  const data = await getComposerData(query)
    .catch((error: unknown) => {
      // A bad param (400) starts a blank trip rather than failing the page.
      if (error instanceof UserFacingError && error.status === 400 && !query.inquiryId) {
        return getComposerData({});
      }
      throw error;
    })
    .catch(pageError(path));
  if (data.inquiry?.convertedTripId) redirect(`${data.viewer.basePath}/${data.inquiry.convertedTripId}`);
  const staff = data.viewer.canAssign ? await getAssignableStaff() : [];
  return <TripComposer data={data} staff={staff} />;
}
