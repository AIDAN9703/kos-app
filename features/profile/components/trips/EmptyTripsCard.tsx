import Link from "next/link";
import { Button } from "@/shared/components/ui/button";

/** My trips when the guest has none yet: one line about what shows here, and the way to a boat. */
export function EmptyTripsCard() {
  return (
    <div className="mx-auto max-w-md py-16 text-center lg:py-24">
      <h2 className="text-lead font-semibold">No trips yet</h2>
      <p className="mt-2 text-body text-muted-foreground">
        Once you book a charter, or we send you a quote, it shows up here with every detail in one
        place.
      </p>
      <Button asChild className="mt-6">
        <Link href="/boats/search">Find a boat</Link>
      </Button>
    </div>
  );
}
