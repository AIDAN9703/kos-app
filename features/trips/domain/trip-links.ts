import { getBaseUrl } from "@/shared/lib/utils/base-url";

/** The staff trip page, for alert links. */
export function adminTripUrl(tripId: string): string {
  return `${getBaseUrl()}/admin/trips/${tripId}`;
}
