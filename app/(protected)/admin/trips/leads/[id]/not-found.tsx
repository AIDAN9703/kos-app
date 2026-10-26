import Link from "next/link";
import { GlassPage } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/** A lead that isn't there (PORTALS 9.3's Not found): it never was, or it was merged. */
export default function LeadNotFound() {
  return (
    <GlassPage>
      <div className="glass-panel flex flex-col items-start gap-4 p-6 md:p-8">
        <p className="text-lg font-semibold">This lead doesn&apos;t exist or was merged.</p>
        <Button asChild variant="glass" className="h-10 border-0 px-5">
          <Link href="/admin/trips">Back to Trips</Link>
        </Button>
      </div>
    </GlassPage>
  );
}
