import { getBoatBookingOptions } from "@/features/payments/checkout.data";
import { MobileBookingDrawerClient } from "./MobileBookingDrawerClient";

/**
 * Mobile booking entry point (server): the "from" price and the booking card
 * in a drawer.
 */
export async function MobileBookingDrawer({ boat }: { boat: { id: string; name: string } }) {
  const options = await getBoatBookingOptions(boat.id);
  return (
    <MobileBookingDrawerClient
      boatId={boat.id}
      boatName={options?.name ?? boat.name}
      options={options && options.bookable ? options : null}
    />
  );
}
