import Link from "next/link";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPage } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/** An offer that isn't there (deleted, or a wrong link): a narrow panel in the admin's frame. */
export default function OfferNotFound() {
  return (
    <GlassPage>
      <EmptyState
        title="Offer not found"
        className="w-full max-w-md"
        action={
          <Button asChild variant="glass" size="pill">
            <Link href="/admin/marketing/offers">Back to Offers</Link>
          </Button>
        }
      >
        This offer was deleted, or the link is wrong.
      </EmptyState>
    </GlassPage>
  );
}
