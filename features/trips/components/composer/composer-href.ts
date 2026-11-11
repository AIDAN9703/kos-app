import { formatSlotLength, type SlotLength } from "@/features/availability/domain/slot";

/**
 * The composer's address with what to start from (PORTALS 3.4):
 * ?leadId= (a lead to convert; the old ?inquiryId= still works),
 * ?customerId=, and ?boatId=&start= (a boat and the moment it starts), with
 * the slot's length and the group when the caller knows them. Pure, so the
 * Calendar, Free boats, the lead face and the person and boat pages build
 * the same links.
 */
export function newTripHref(
  o: {
    leadId?: string | null;
    customerId?: string | null;
    boatId?: string | null;
    startsAt?: Date | null;
    length?: SlotLength | null;
    guests?: number | null;
  },
  basePath = "/admin/trips"
): string {
  const query = new URLSearchParams();
  if (o.leadId) query.set("leadId", o.leadId);
  if (o.customerId) query.set("customerId", o.customerId);
  if (o.boatId) query.set("boatId", o.boatId);
  if (o.startsAt) query.set("start", o.startsAt.toISOString());
  if (o.length != null) query.set("length", formatSlotLength(o.length));
  if (o.guests) query.set("guests", String(o.guests));
  const qs = query.toString();
  return qs ? `${basePath}/new?${qs}` : `${basePath}/new`;
}
