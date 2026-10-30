import Link from "next/link";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPage } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/** A boat that isn't there: a narrow panel in the admin's frame, not the site's 404. */
export default function BoatNotFound() {
  return (
    <GlassPage>
      <EmptyState
        title="Boat not found"
        className="w-full max-w-md"
        action={
          <Button asChild variant="glass" size="pill">
            <Link href="/admin/boats">Back to Boats</Link>
          </Button>
        }
      >
        This boat doesn&apos;t exist, or the link is wrong.
      </EmptyState>
    </GlassPage>
  );
}
