import Link from "next/link";
import { GlassPage } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/** A trip that isn't there, or isn't the broker's (PORTALS 9.3's Not found). */
export default function BrokerTripNotFound() {
  return (
    <GlassPage>
      <div className="glass-panel flex flex-col items-start gap-4 p-6 md:p-8">
        <p className="text-lg font-semibold">This trip doesn&apos;t exist or was merged.</p>
        <Button asChild variant="glass" className="h-10 border-0 px-5">
          <Link href="/brokers">Back to Trips</Link>
        </Button>
      </div>
    </GlassPage>
  );
}
