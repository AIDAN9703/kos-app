"use client";

import type { ReactNode } from "react";
import { Button } from "@/shared/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/shared/components/ui/sheet";

/**
 * Below 1280px, where there's no rail: a chip in the conversation's header
 * ("Details" for the guest, "Trip" for the team) that opens the rail's
 * content in a sheet from the right, full width on a phone. The phone's
 * conversation is a fixed layer at z-60, so the sheet and its scrim sit
 * above it.
 */
export function TripDetailsSheet({
  label,
  children,
}: {
  label: "Details" | "Trip";
  /** The rail's content, without its padding. */
  children: ReactNode;
}) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="secondary" size="chip">
          {label}
        </Button>
      </SheetTrigger>
      <SheetContent
        side="right"
        overlayClassName="z-[70]"
        className="z-[70] w-full overflow-y-auto p-6 sm:max-w-[400px]"
      >
        <SheetTitle className="sr-only">Trip details</SheetTitle>
        {children}
      </SheetContent>
    </Sheet>
  );
}
