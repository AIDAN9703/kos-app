"use client";

import { startTransition, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/shared/components/ui/button";

/**
 * A profile page that failed to load. It says so inside the profile's own
 * frame (the rail and the tabs stay), with one button that reads the page
 * again, instead of falling through to the site's error page.
 */
export default function ProfileError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();

  useEffect(() => {
    console.error("[Profile] the page didn't load:", error);
  }, [error]);

  return (
    <div className="rounded-card bg-muted px-6 py-10 sm:px-10 sm:py-12">
      <h1 className="text-heading font-semibold">This page didn&apos;t load</h1>
      <p className="mt-2 max-w-lg text-body text-muted-foreground">
        Nothing was changed. Try again, and if it keeps happening call us at (305) 521-8877.
      </p>
      <Button
        className="mt-6"
        onClick={() =>
          startTransition(() => {
            router.refresh();
            reset();
          })
        }
      >
        Try again
      </Button>
      {error.digest ? (
        <p className="mt-4 text-caption text-muted-foreground">Reference {error.digest}</p>
      ) : null}
    </div>
  );
}
