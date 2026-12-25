"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { putBoatsLiveAction, setBoatsRegionAction } from "@/features/boats/boat-rates.actions";
import type { BoatsChangeResult } from "@/features/boats/boat-rates.types";
import { pickableRegions, regionNameIn } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
import { saveError } from "@/shared/components/EditRow";
import { Button } from "@/shared/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import type { RegionId } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { plural } from "@/shared/lib/utils/plural";

/**
 * Over the Boats list while boats are ticked: one region for all of them, and
 * putting the hidden ones on the site. Each boat changes on its own, so one
 * with something in the way (trips, no rate) stays as it is and is listed
 * here with the reason, while the rest change.
 */
export function BoatsBulkBar({
  boatIds,
  hiddenIds,
  regions,
  failed,
  onDone,
  onClear,
}: {
  boatIds: string[];
  /** Those of them not on the site. */
  hiddenIds: string[];
  regions: RegionChoice[];
  /** What the last try left where it was, and why. */
  failed: BoatsChangeResult["failed"];
  onDone: (result: BoatsChangeResult) => void;
  onClear: () => void;
}) {
  const { toast } = useToast();
  const [regionId, setRegionId] = useState<RegionId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState<"region" | "live" | null>(null);
  const [pending, start] = useTransition();

  function run(
    which: "region" | "live",
    action: () => Promise<ActionResponse<BoatsChangeResult>>,
    said: { changed: string; none: string }
  ) {
    setRunning(which);
    start(async () => {
      setError(null);
      // A request that fails outright (offline, a stale action) says so too.
      const result = await action().catch(
        (): ActionResponse<BoatsChangeResult> => ({ success: false })
      );
      if (!result.success || !result.data) {
        setError(saveError(result));
        return;
      }
      const { changed, failed: stayed } = result.data;
      if (changed > 0) toast({ title: `${plural(changed, "boat")} ${said.changed}` });
      else if (stayed.length === 0) toast({ title: said.none });
      onDone(result.data);
    });
  }

  function setRegion() {
    if (!regionId) return;
    const region = regionNameIn(regions, regionId);
    run("region", () => setBoatsRegionAction({ boatIds, regionId }), {
      changed: `moved to ${region}`,
      none: `Already in ${region}`,
    });
  }

  function putLive() {
    run("live", () => putBoatsLiveAction({ boatIds: hiddenIds }), {
      changed: "put live",
      none: "Already live",
    });
  }

  return (
    <div className="glass-panel mb-3 flex shrink-0 flex-col gap-3 px-5 py-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <p aria-live="polite" className="mr-auto text-sm font-semibold text-foreground">
          {boatIds.length > 0 ? `${boatIds.length} selected` : null}
        </p>
        {boatIds.length > 0 ? (
          // On a phone the picker and its button take a line of their own.
          <div className="flex w-full gap-2.5 max-sm:order-last sm:w-auto">
            <Select value={regionId ?? ""} onValueChange={setRegionId} disabled={pending}>
              <SelectTrigger
                aria-label="Region"
                className="h-10 min-w-0 flex-1 rounded-full px-4 sm:w-52 sm:flex-none"
              >
                <SelectValue placeholder="Region" />
              </SelectTrigger>
              <SelectContent>
                {pickableRegions(regions).map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="button" size="pill" onClick={setRegion} disabled={pending || !regionId}>
              {pending && running === "region" ? <Loader2 className="animate-spin" /> : null}
              Set region
            </Button>
          </div>
        ) : null}
        {hiddenIds.length > 0 ? (
          <Button type="button" variant="glass" size="pill" onClick={putLive} disabled={pending}>
            {pending && running === "live" ? <Loader2 className="animate-spin" /> : null}
            Put live
          </Button>
        ) : null}
        <Button type="button" variant="glass" size="pill" onClick={onClear} disabled={pending}>
          Clear
        </Button>
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {failed.length > 0 ? (
        <div role="alert" className="border-t border-glass-border pt-3 text-sm">
          <p className="font-semibold text-foreground">{failed.length} not changed</p>
          <ul className="mt-1.5 flex max-h-40 flex-col gap-1.5 overflow-y-auto">
            {failed.map((f) => (
              <li key={f.boatId} className="text-muted-foreground">
                <Link
                  href={`/admin/boats/${f.boatId}`}
                  className="font-medium text-foreground underline underline-offset-4"
                >
                  {f.name}
                </Link>
                {": "}
                {f.error}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
