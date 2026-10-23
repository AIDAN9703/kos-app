import { getBoatBookingOptions } from "@/features/payments/checkout.data";
import type { BookingPickerLayout } from "../shared/booking-picker-layout";
import { BoatQuestionCard } from "./BoatQuestionCard";
import { BookingFormClient } from "./BookingFormClient";

export type { BookingVariant } from "./BookingFormClient";

/**
 * The boat page's booking card (server): the boat's lengths and prices,
 * worked out from its rates with the service fee included (rule 4.1), then
 * the client form. A boat that can't be booked online yet gets the question
 * form instead. `serviceFee` is accepted for the boat page's old props and
 * ignored: the price comes from the policy, on the server.
 */
export async function BookingForm({
  boat,
  layout = "popover",
  bare = false,
}: {
  boat: { id: string; name: string };
  serviceFee?: unknown;
  layout?: BookingPickerLayout;
  bare?: boolean;
}) {
  const options = await getBoatBookingOptions(boat.id);
  if (!options || !options.bookable) {
    return <BoatQuestionCard boatId={boat.id} boatName={options?.name ?? boat.name} bare={bare} />;
  }
  return <BookingFormClient options={options} layout={layout} bare={bare} />;
}
