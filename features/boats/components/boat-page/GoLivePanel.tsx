"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { saveBoatBookingSettingsAction } from "@/features/boats/boat-rates.actions";
import type { GoLiveItem, GoLiveStep } from "@/features/boats/domain/boat-page";
import type { HiddenBy } from "@/features/boats/queries/boat-visibility.reads";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { saveError } from "@/shared/components/EditRow";
import { BoatChip } from "../BoatChips";

/** Where each step is done on the page. */
const WHERE: Record<GoLiveStep, { href: string; action: string }> = {
  photos: { href: "#listing", action: "Add photos" },
  rate: { href: "#rates", action: "Set rates" },
  region: { href: "#rules", action: "Pick a region" },
  location: { href: "#listing", action: "Add location" },
  insurance: { href: "#insurance", action: "Add insurance" },
};

/**
 * To go live (PORTALS 9.8), only while the boat is hidden: what's left, each
 * with a button to the block where it's done, and Put it live, gold once
 * every step is done (until then the next step is what's left). Going live
 * needs a region and a location (the booking settings check them) and approves a listing its
 * owner made.
 */
export function GoLivePanel({
  boatId,
  steps,
  awaitingSetup,
  hiddenBy,
}: {
  boatId: string;
  steps: GoLiveItem[];
  awaitingSetup: boolean;
  hiddenBy: HiddenBy | null;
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

  const ready = steps.every((s) => s.done);

  return (
    <GlassPanel
      title="To go live"
      aside={
        <Button
          type="button"
          variant={ready ? "default" : "glass"}
          size="pill-sm"
          onClick={putLive}
          disabled={pending}
        >
          {pending ? <Loader2 className="animate-spin" /> : "Put it live"}
        </Button>
      }
    >
      {awaitingSetup ? (
        <p className="text-sm text-muted-foreground">
          Its owner listed it. Look it over, then put it live.
        </p>
      ) : null}
      {hiddenBy === "OWNER" || hiddenBy === "UNKNOWN" ? (
        <p className="text-sm font-medium text-foreground">
          {hiddenBy === "OWNER"
            ? "Its owner took it off the site."
            : "Its owner may have taken it off the site."}{" "}
          Check with them before you put it back.
        </p>
      ) : null}
      <ul className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
        {steps.map((s) => (
          <li
            key={s.step}
            className="flex min-h-12 items-center gap-3 border-t border-glass-border py-2 text-sm"
          >
            <span
              className={cn(
                "min-w-0 flex-1",
                s.done ? "text-muted-foreground" : "font-medium text-foreground"
              )}
            >
              {s.label}
            </span>
            {s.done ? (
              <BoatChip tone="success">Done</BoatChip>
            ) : (
              <Button asChild variant="glass" size="pill-sm" className="shrink-0">
                <a href={WHERE[s.step].href}>{WHERE[s.step].action}</a>
              </Button>
            )}
          </li>
        ))}
      </ul>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </GlassPanel>
  );
}
