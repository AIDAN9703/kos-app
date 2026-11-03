"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { timezoneWords } from "@/features/settings/domain/regions";
import { setRegionActiveAction } from "@/features/settings/regions.actions";
import type { RegionRow } from "@/features/settings/settings.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Switch } from "@/shared/components/ui/switch";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { RegionId } from "@/shared/domain/values";

function boatsLine(region: RegionRow): string {
  if (region.boatCount === 0) return "No boats";
  const live = `${region.liveBoatCount} live boat${region.liveBoatCount === 1 ? "" : "s"}`;
  const hidden = region.boatCount - region.liveBoatCount;
  return hidden > 0 ? `${live} · ${hidden} hidden` : live;
}

/**
 * Settings > Regions: one row per region with an On/Off switch, saved as
 * it's flipped. A region with live boats stays on (the server says so too),
 * so it shows "On" in words, not a switch that can't move; so does every
 * region without `canEdit` (a super admin's). A short list, so the panel
 * keeps a reading width rather than the page's.
 */
export function RegionsList({ regions, canEdit }: { regions: RegionRow[]; canEdit: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  // What each switch shows while its save is on the way.
  const [flipped, setFlipped] = useState<Partial<Record<RegionId, boolean>>>({});

  function flip(region: RegionRow, active: boolean) {
    setFlipped((f) => ({ ...f, [region.id]: active }));
    startTransition(async () => {
      const result = await setRegionActiveAction({ regionId: region.id, active });
      if (result.success) {
        toast({ title: `${region.name} is ${active ? "on" : "off"}` });
        router.refresh();
      } else {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
      }
      setFlipped((f) => {
        const next = { ...f };
        delete next[region.id];
        return next;
      });
    });
  }

  return (
    <GlassPanel
      title="Where KOS takes trips"
      aside={canEdit ? null : <span className="text-[13px] text-muted-foreground">Read-only</span>}
      rows
      className="w-full max-w-3xl"
    >
      <p className="pt-4 pb-1 text-[13px] leading-5 text-muted-foreground">
        A region that&apos;s off takes no new trips, leads or boats. Those already there keep it.
      </p>
      <ul className="flex flex-col">
        {regions.map((region) => {
          const on = flipped[region.id] ?? region.isActive;
          const locked = region.isActive && region.liveBoatCount > 0;
          return (
            <li
              key={region.id}
              className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-1 border-b border-glass-border py-3 last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{region.name}</p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">
                  {timezoneWords(region.timezone)} · {boatsLine(region)}
                  {locked ? ", so it stays on" : null}
                </p>
              </div>
              {locked || !canEdit ? (
                <span className="text-sm text-foreground">{on ? "On" : "Off"}</span>
              ) : (
                <label className="flex items-center gap-3 text-sm text-muted-foreground">
                  <span className="w-7 text-right">{on ? "On" : "Off"}</span>
                  <Switch
                    checked={on}
                    disabled={pending && flipped[region.id] !== undefined}
                    onCheckedChange={(checked) => flip(region, checked)}
                    aria-label={`${region.name} on`}
                  />
                </label>
              )}
            </li>
          );
        })}
      </ul>
    </GlassPanel>
  );
}
