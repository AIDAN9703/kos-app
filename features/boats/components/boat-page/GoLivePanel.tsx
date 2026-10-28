"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { saveBoatBookingSettingsAction } from "@/features/boats/boat-rates.actions";
import type { GoLiveItem, GoLiveStep } from "@/features/boats/domain/boat-page";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { saveError } from "./EditRow";

/** Where each step is done on the page. */
const WHERE: Record<GoLiveStep, { href: string; action: string }> = {
  photos: { href: "#listing", action: "Add photos" },
  rate: { href: "#rates", action: "Set rates" },
  region: { href: "#rules", action: "Pick a region" },
  insurance: { href: "#insurance", action: "Add insurance" },
};

/**
 * To go live (PORTALS 9.8), only while the boat is hidden: what's left, each
 * with a link to the block where it's done, and Put it live. Going live
 * needs a region (the booking settings check it) and approves a listing its
 * owner made.
 */
export function GoLivePanel({
  boatId,
  steps,
  awaitingSetup,
}: {
  boatId: string;
  steps: GoLiveItem[];
  awaitingSetup: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function putLive() {
    start(async () => {
      setError(null);
      const result = await saveBoatBookingSettingsAction({ boatId, patch: { active: true } });
      if (result.success) {
        toast({ title: "It's live", description: "Guests can find and book it now." });
        router.refresh();
      } else {
        setError(saveError(result));
      }
    });
  }

  return (
    <GlassPanel
      title={awaitingSetup ? "Its owner listed it: to go live" : "To go live"}
      aside={
        <Button type="button" variant="glass" className="h-9 rounded-full px-4" onClick={putLive} disabled={pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : "Put it live"}
        </Button>
      }
      className="mb-4"
    >
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map((s) => (
          <li
            key={s.step}
            className={cn(
              "flex min-h-12 items-center gap-2.5 rounded-2xl px-3.5 py-2 text-sm",
              s.done ? "bg-glass-inset text-muted-foreground" : "bg-warning-soft text-foreground"
            )}
          >
            <span className="min-w-0 flex-1">{s.label}</span>
            {s.done ? (
              <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-success-soft px-2.5 text-xs font-semibold text-success ring-1 ring-inset ring-success/40">
                Done
              </span>
            ) : (
              <a href={WHERE[s.step].href} className="shrink-0 text-xs font-semibold underline underline-offset-4">
                {WHERE[s.step].action}
              </a>
            )}
          </li>
        ))}
      </ul>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </GlassPanel>
  );
}
