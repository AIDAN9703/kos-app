import Link from "next/link";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPage } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/** A campaign that isn't there (deleted, or a wrong link): a narrow panel in the admin's frame. */
export default function CampaignNotFound() {
  return (
    <GlassPage>
      <EmptyState
        title="Campaign not found"
        className="w-full max-w-md"
        action={
          <Button asChild variant="glass" size="pill">
            <Link href="/admin/marketing/campaigns">Back to Campaigns</Link>
          </Button>
        }
      >
        This campaign was deleted, or the link is wrong.
      </EmptyState>
    </GlassPage>
  );
}
