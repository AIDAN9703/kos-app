"use client";

import { startTransition, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";

/**
 * An admin page that failed to load (PORTALS 9.6, States): it says so in the
 * admin theme, under the top bar, with a Retry pill that reads the page
 * again. The shell (the top bar, search, the bell) stays: this boundary sits
 * inside the admin layout. Today and Money still catch their own blocks.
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
        <button
          type="button"
          onClick={retry}
          className="inline-flex h-10 items-center gap-1.5 self-start rounded-full bg-glass-inset px-4 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          Couldn&apos;t load this ·<span className="font-semibold text-foreground">Retry</span>
        </button>
        {error.digest ? (
          <p className="text-xs text-muted-foreground">Reference {error.digest}</p>
        ) : null}
      </GlassPanel>
    </GlassPage>
  );
}
