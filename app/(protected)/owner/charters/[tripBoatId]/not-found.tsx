import Link from "next/link";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPage } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/** A charter that isn't there, or isn't on this owner's boats: a narrow panel in the portal's frame, not the site's 404. */
export default function OwnerCharterNotFound() {
  return (
    <GlassPage width="site">
      <EmptyState
        title="Charter not found"
        className="w-full max-w-md"
        action={
          <Button asChild variant="glass" size="pill">
            <Link href="/owner/charters">Back to Charters</Link>
          </Button>
        }
      >
        This charter isn&apos;t on one of your boats, or the link is wrong.
      </EmptyState>
    </GlassPage>
  );
}
