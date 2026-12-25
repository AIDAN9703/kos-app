"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { seasonWords, timezoneWords } from "@/features/settings/domain/regions";
import { setRegionActiveAction } from "@/features/settings/regions.actions";
import type { RegionRow, RegionsPage } from "@/features/settings/settings.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { Switch } from "@/shared/components/ui/switch";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { RegionId } from "@/shared/domain/values";
import { plural } from "@/shared/lib/utils/plural";
import { RegionSheet } from "./RegionSheet";

function boatsLine(region: RegionRow): string {
  if (region.boatCount === 0) return "No boats";
  const live = plural(region.liveBoatCount, "live boat");
  const hidden = region.boatCount - region.liveBoatCount;
  return hidden > 0 ? `${live} · ${hidden} hidden` : live;
}

/**
 * Settings > Regions: one row per region, with a pencil for its name, time
 * zone and months, and an On/Off switch, saved as it's flipped. A region with live boats stays on (the server says so too),
 * so it shows "On" in words, not a switch that can't move; so does every
 * region without `canEdit` (a super admin's). A short list, so the panel
 * keeps a reading width rather than the page's.
 */
export function RegionsList({ regions, boatsWithoutRegion, canEdit }: RegionsPage) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<RegionRow | null>(null);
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
      {boatsWithoutRegion > 0 ? (
        <p className="pb-1 text-[13px] leading-5 text-foreground">
          {plural(boatsWithoutRegion, "boat")} {boatsWithoutRegion === 1 ? "has" : "have"} no
          region, so {boatsWithoutRegion === 1 ? "it" : "they"} can&apos;t be on the site.{" "}
          <Link
            href="/admin/boats?noRegion=true"
            className="font-medium underline underline-offset-4 hover:text-title"
          >
            Set {boatsWithoutRegion === 1 ? "its region" : "their regions"}
          </Link>
        </p>
      ) : null}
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
                  {timezoneWords(region.timezone)} · {seasonWords(region)} · {boatsLine(region)}
                  {locked ? ", so it stays on" : null}
                </p>
              </div>
              {canEdit ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Edit ${region.name}`}
                  onClick={() => setEditing(region)}
                >
                  <Pencil />
                </Button>
              ) : null}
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
      {editing ? (
        <RegionSheet key={editing.id} region={editing} onClose={() => setEditing(null)} />
      ) : null}
    </GlassPanel>
  );
}
