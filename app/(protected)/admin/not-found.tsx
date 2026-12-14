import Link from "next/link";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPage } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/** Anything else under /admin that calls notFound(): a narrow panel inside the admin's shell, so staff never drop out to the site's 404. Records with their own (trips, leads, people, owners, boats) say which. */
export default function AdminNotFound() {
  return (
    <GlassPage>
      <EmptyState
        title="Page not found"
        className="w-full max-w-md"
        action={
          <Button asChild variant="glass" size="pill">
            <Link href="/admin">Back to Dashboard</Link>
          </Button>
        }
      >
        Nothing lives at this link. It may be an old one.
      </EmptyState>
    </GlassPage>
  );
}
