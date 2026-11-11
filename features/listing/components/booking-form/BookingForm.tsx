import { getBoatBookingOptions } from "@/features/payments/checkout.data";
import { BoatQuestionCard } from "./BoatQuestionCard";
import { BookingFormClient } from "./BookingFormClient";

/**
 * The boat page's booking card (server): the boat's lengths and prices,
 * worked out from its rates with the service fee included (rule 4.1), then
 * the client form. A boat that can't be booked online yet gets the question
 * form instead.
 */
export async function BookingForm({ boat }: { boat: { id: string; name: string } }) {
  const options = await getBoatBookingOptions(boat.id);
  if (!options || !options.bookable) {
    return <BoatQuestionCard boatId={boat.id} boatName={options?.name ?? boat.name} />;
  }
  return <BookingFormClient options={options} />;
}
