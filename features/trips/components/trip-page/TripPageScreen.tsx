import { getCrewOptions } from "@/features/profiles/profiles.data";
import { getTripPage } from "../../trip.data";
import { getAssignableStaff } from "../../trips-board.data";
import { pageError } from "./page-errors";
import { TripPage } from "./TripPage";

/**
 * The trip page for /admin/trips/[id] and /brokers/trips/[id]: the trip, the
 * captains and crew who can be put on it, and who it can be assigned to.
 * A trip the viewer can't see is "not found".
 */
export async function TripPageScreen({ id, path }: { id: string; path: string }) {
  const trip = await getTripPage(id).catch(pageError(path));
  const crew = await getCrewOptions();
  const staff = trip.viewer.canAssign ? await getAssignableStaff() : [];
  return <TripPage trip={trip} crew={crew} staff={staff} />;
}
