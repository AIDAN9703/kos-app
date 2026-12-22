import Link from "next/link";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPage } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/** An owner account that isn't there: a narrow panel in the admin's frame, not the site's 404. */
export default function OwnerNotFound() {
  return (
    <GlassPage>
      <EmptyState
        title="Owner not found"
        className="w-full max-w-md"
        action={
          <Button asChild variant="glass" size="pill">
            <Link href="/admin/directory?role=owner">Back to Directory</Link>
          </Button>
        }
      >
        This owner account doesn&apos;t exist, or the link is wrong.
      </EmptyState>
    </GlassPage>
  );
}
