"use client";

import { useEffect } from "react";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPage } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/**
 * A Marketing page that failed to load. Its own boundary, inside the Marketing layout, so it keeps
 * the Marketing look (the admin's own sits above that layout). `retry` reads the page again.
 */
export default function MarketingError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("[Marketing] the page didn't load:", error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error ? String(error.digest) : null;
  return (
    <GlassPage>
      <EmptyState
        title="This page didn't load"
        className="w-full max-w-md"
        action={
          <Button type="button" size="pill" onClick={() => retry()}>
            Try again
          </Button>
        }
      >
        {digest ? `If it keeps happening, the reference is ${digest}.` : null}
      </EmptyState>
    </GlassPage>
  );
}
