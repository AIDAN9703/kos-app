import Link from "next/link";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPage } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/** A boat that isn't there, or isn't this owner's: a narrow panel in the portal's frame, not the site's 404. */
export default function OwnerBoatNotFound() {
  return (
    <GlassPage width="site">
      <EmptyState
        title="Boat not found"
        className="w-full max-w-md"
        action={
          <Button asChild variant="glass" size="pill">
            <Link href="/owner/boats">Back to My boats</Link>
          </Button>
        }
      >
        This boat isn&apos;t one of yours, or the link is wrong.
      </EmptyState>
    </GlassPage>
  );
}
