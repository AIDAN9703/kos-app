"use client";

import { useId } from "react";
import { MapPin } from "lucide-react";
import {
  DateField,
  GuestsField,
  LengthField,
  SlotLabel,
  StartField,
} from "@/features/availability/components/SlotFields";
import { clockLabel } from "@/features/availability/domain/slot";
import { pickableRegions } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import type { RegionId } from "@/shared/domain/values";
import type { SlotDraft } from "./composer-state";

const ANY_REGION = "any";

/**
 * When and who (PORTALS 9.4): the day, the start, the group and the region,
 * then the length chips with the time they make. Free boats looks for this
 * slot, and every boat on the trip takes it on its own clock.
 */
export function WhenAndWho({
  slot,
  onChange,
  regions,
}: {
  slot: SlotDraft;
  onChange: (patch: Partial<SlotDraft>) => void;
  regions: RegionChoice[];
}) {
  const regionId = useId();
  const end = slot.length === "day" ? null : (slot.startMinute + slot.length * 60) % 1440;
  return (
    <GlassPanel title="When and who" className="gap-5 p-5 md:p-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <DateField value={slot.date || null} onChange={(date) => onChange({ date })} />
        <StartField value={slot.startMinute} onChange={(startMinute) => onChange({ startMinute })} />
        <GuestsField value={slot.guests} onChange={(guests) => onChange({ guests })} />
        <div>
          <SlotLabel htmlFor={regionId}>Region</SlotLabel>
          <Select
            value={slot.regionId ?? ANY_REGION}
            onValueChange={(v) => onChange({ regionId: v === ANY_REGION ? null : (v as RegionId) })}
          >
            <SelectTrigger
              id={regionId}
              className="h-11 w-full rounded-full border-glass-border bg-glass-inset px-4 text-sm"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <SelectValue />
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY_REGION}>Any region</SelectItem>
              {pickableRegions(regions, slot.regionId).map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <LengthField
        value={slot.length}
        style="long"
        onChange={(length) => onChange({ length })}
        aside={
          <span className="text-[13px] tabular-nums text-muted-foreground">
            {end === null
              ? `${clockLabel(slot.startMinute)} to ${clockLabel(slot.startMinute)} the next day`
              : `${clockLabel(slot.startMinute)}–${clockLabel(end)}`}
          </span>
        }
      />
    </GlassPanel>
  );
}
