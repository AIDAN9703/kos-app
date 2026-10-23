import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/shared/components/ui/button";

/**
 * The board's one way in (adapted from the old BookingsHeaderCta): the trip
 * composer. A call or a DM that isn't a booking yet is logged as an inquiry
 * instead.
 */
export function NewTripButton({ basePath }: { basePath: "/admin/trips" | "/brokers/trips" }) {
  return (
    <Button asChild className="h-9 gap-1.5 rounded-full px-4 font-semibold">
      <Link href={`${basePath}/new`}>
        <Plus className="h-3.5 w-3.5" />
        New trip
      </Link>
    </Button>
  );
}
