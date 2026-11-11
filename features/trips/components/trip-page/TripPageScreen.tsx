import { getThread } from "@/features/chat/chat.data";
import { getCrewOptions } from "@/features/profiles/profiles.data";
import type { StaffPortal } from "../../staff-portal";
import { getTripPage } from "../../trip.data";
import { getAssignChoices } from "../../trips-board.data";
import { pageError } from "@/shared/lib/utils/page-errors";
import { TripPage } from "./TripPage";

/**
 * The trip page for /admin/trips/[id] and /brokers/trips/[id]: the trip, its
 * messages with the guest (as the team), the crew who can be put on it (for
 * those who assign them), and who it can be assigned to.
 * A trip the viewer can't see is "not found". The portal is the route's, so
 * an admin who is also a broker sees a broker's page under /brokers (its
 * links, no KOS keeps or owner pay; staff-portal.ts).
 */
export async function TripPageScreen({ id, path }: { id: string; path: string }) {
  const portal: StaffPortal = path.startsWith("/brokers/") ? "broker" : "admin";
  const trip = await getTripPage(id, portal).catch(pageError(path));
  const messages = await getThread(trip.tripId, "team").catch(pageError(path));
  const crew = trip.viewer.canConfirm ? await getCrewOptions() : [];
  const assign = trip.viewer.canAssign
    ? await getAssignChoices({ customerId: trip.customer.id, assignedId: trip.staff?.userId })
    : null;
  return <TripPage trip={trip} messages={messages} crew={crew} assign={assign} />;
}
