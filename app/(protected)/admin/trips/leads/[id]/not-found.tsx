import Link from "next/link";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPage } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/**
 * A lead that isn't there (PORTALS 9.3's Not found): it never was, or it was
 * merged. A narrow panel, not a narrower page, as in the broker portal.
 */
export default function LeadNotFound() {
  return (
    <GlassPage>
      <EmptyState
        title="Lead not found"
        className="w-full max-w-md"
        action={
          <Button asChild variant="glass" size="pill">
            <Link href="/admin/trips">Back to Trips</Link>
          </Button>
        }
      >
        This lead doesn&apos;t exist or was merged into another.
      </EmptyState>
    </GlassPage>
  );
}
