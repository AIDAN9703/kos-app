import Link from "next/link";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPage } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/** A person who isn't there (a bad id): a narrow panel in the admin's frame, not the site's 404. */
export default function PersonNotFound() {
  return (
    <GlassPage>
      <EmptyState
        title="Person not found"
        className="w-full max-w-md"
        action={
          <Button asChild variant="glass" size="pill">
            <Link href="/admin/directory">Back to Directory</Link>
          </Button>
        }
      >
        This person doesn&apos;t exist, or the link is wrong.
      </EmptyState>
    </GlassPage>
  );
}
