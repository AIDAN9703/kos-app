"use client";

import { startTransition, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { RetryPill } from "@/shared/admin/components/RetryPill";

/**
 * An admin page that failed to load (PORTALS 9.6, States): it says so in the
 * admin theme, under the top bar, with a Retry pill that reads the page
 * again. The shell (the top bar, search, the bell) stays: this boundary sits
 * inside the admin layout. The Dashboard and Money still catch their own blocks.
 */
export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    console.error(`[Admin] ${pathname} didn't load:`, error);
  }, [error, pathname]);

  function retry() {
    startTransition(() => {
      router.refresh();
      reset();
    });
  }

  return (
    <GlassPage>
      <GlassPanel>
        <RetryPill onRetry={retry} />
        {error.digest ? (
          <p className="text-xs text-muted-foreground">Reference {error.digest}</p>
        ) : null}
      </GlassPanel>
    </GlassPage>
  );
}
