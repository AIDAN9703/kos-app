"use client";

import { useId } from "react";
import { Minus, Plus } from "lucide-react";
import {
  SLOT_LENGTHS,
  clockLabel,
  formatSlotLength,
  formatStartMinute,
  parseSlotLength,
  slotLengthLabel,
  startChoices,
} from "@/features/availability/domain/slot";
import { pickableRegions } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters/SegmentedPills";
import { Button } from "@/shared/components/ui/button";
import { DatePicker } from "@/shared/components/ui/date-picker";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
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
 * then the length pills with the time they make. Free boats looks for this
 * slot, and every boat on the trip takes it on its own clock. The fields are
 * the shared form controls, as in the calendar's SlotFields.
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
  const ids = { date: useId(), start: useId(), guests: useId(), region: useId() };
  const end = slot.length === "day" ? null : (slot.startMinute + slot.length * 60) % 1440;
  const starts = startChoices().includes(slot.startMinute)
    ? startChoices()
    : [...startChoices(), slot.startMinute].sort((a, b) => a - b);
  const lengths = SLOT_LENGTHS.includes(slot.length)
    ? SLOT_LENGTHS
    : [...SLOT_LENGTHS, slot.length];
  const n = Number.parseInt(slot.guests, 10);
  const step = (by: number) =>
    onChange({ guests: String(Math.max(1, (Number.isFinite(n) ? n : 0) + by)) });

  return (
    <GlassPanel title="When and who" className="gap-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Field label="Date" htmlFor={ids.date}>
          <DatePicker id={ids.date} value={slot.date} onChange={(date) => onChange({ date })} />
        </Field>
        <Field label="Start" htmlFor={ids.start}>
          <Select
            value={formatStartMinute(slot.startMinute)}
            onValueChange={(v) =>
              onChange({ startMinute: Number(v.slice(0, 2)) * 60 + Number(v.slice(3)) })
            }
          >
            <SelectTrigger id={ids.start}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {starts.map((m) => (
                <SelectItem key={m} value={formatStartMinute(m)}>
                  {clockLabel(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Guests" htmlFor={ids.guests}>
          <div className="flex items-center gap-1.5">
            <Input
              id={ids.guests}
              inputMode="numeric"
              value={slot.guests}
              onChange={(e) => onChange({ guests: e.target.value.replace(/\D/g, "").slice(0, 4) })}
            />
            <Button
              type="button"
              variant="glass"
              size="icon"
              aria-label="Fewer guests"
              className="size-9 shrink-0 rounded-full border-0"
              onClick={() => step(-1)}
            >
              <Minus />
            </Button>
            <Button
              type="button"
              variant="glass"
              size="icon"
              aria-label="More guests"
              className="size-9 shrink-0 rounded-full border-0"
              onClick={() => step(1)}
            >
              <Plus />
            </Button>
          </div>
        </Field>
        <Field label="Region" htmlFor={ids.region}>
          <Select
            value={slot.regionId ?? ANY_REGION}
            onValueChange={(v) => onChange({ regionId: v === ANY_REGION ? null : (v as RegionId) })}
          >
            <SelectTrigger id={ids.region}>
              <SelectValue />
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
        </Field>
      </div>
      <Field label="Length">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* A phone scrolls the pills in their own row, not the page. */}
          <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
            <SegmentedPills
              label="Length"
              value={formatSlotLength(slot.length)}
              onChange={(v) => {
                const length = parseSlotLength(v);
                if (length !== null) onChange({ length });
              }}
              options={lengths.map((l) => ({
                value: formatSlotLength(l),
                label: slotLengthLabel(l, "long"),
              }))}
            />
          </div>
          <span className="text-[13px] tabular-nums text-muted-foreground">
            {end === null
              ? `${clockLabel(slot.startMinute)} to ${clockLabel(slot.startMinute)} the next day`
              : `${clockLabel(slot.startMinute)}–${clockLabel(end)}`}
          </span>
        </div>
      </Field>
    </GlassPanel>
  );
}
