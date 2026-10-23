import { permanentRedirect } from "next/navigation";

/** The old address of My trips: links in old emails keep working. */
export default function OldTripsPage() {
  permanentRedirect("/profile/trips");
}
