import Link from "next/link";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPage } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/** A trip that isn't there, or isn't the broker's (PORTALS 9.3's Not found): a narrow panel, not a narrower page. */
export default function BrokerTripNotFound() {
  return (
    <GlassPage>
      <EmptyState
        title="This trip doesn't exist or was merged"
        className="w-full max-w-md"
        action={
          <Button asChild variant="glass" size="pill">
            <Link href="/brokers">Back to Trips</Link>
          </Button>
        }
      >
        It may have been merged into another trip, or it isn&apos;t one of yours.
      </EmptyState>
    </GlassPage>
  );
}
