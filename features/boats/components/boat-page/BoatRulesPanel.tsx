"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { saveBoatBookingSettingsAction } from "@/features/boats/boat-rates.actions";
import { minuteToTime, timeToMinute } from "@/features/boats/boat-presentation";
import { hoursLabel, hoursText, minutesText } from "@/features/boats/domain/boat-page";
import {
  OWNER_APPROVAL_CHOICES,
  instantBookApprovalError,
} from "@/features/boats/domain/owner-approval";
import { pickableRegions, regionNameIn } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Switch } from "@/shared/components/ui/switch";
import type { OwnerApproval, RegionId } from "@/shared/domain/values";
import { EditRow, InfoRow, RowField, saveError } from "@/shared/components/EditRow";

export interface BoatRulesValues {
  regionId: RegionId | null;
  capacity: number;
  minRentalHours: number | null;
  advanceNoticeHours: number | null;
  turnaroundMinutes: number;
  operatingStartMinute: number | null;
  operatingEndMinute: number | null;
  instantBook: boolean;
  ownerApproval: OwnerApproval;
}

/** A whole number typed in a row, or null when it's left empty; NaN for the door to refuse. */
const wholeOrNull = (text: string): number | null => (text.trim() === "" ? null : Number(text));

/**
 * Booking rules (PORTALS 9.8): region, guests, minimum, notice, turnaround,
 * hours, Instant book and Owner approval, each saved on its own through the
 * booking settings (checked and logged there). Instant book needs
 * Pre-approved (7.1); a KOS fleet boat is never asked, so it has no Owner
 * approval row.
 */
export function BoatRulesPanel({
  boatId,
  values: v,
  ownerIsHouse,
  regions,
  className,
}: {
  boatId: string;
  values: BoatRulesValues;
  ownerIsHouse: boolean;
  regions: RegionChoice[];
  className?: string;
}) {
  const save = (patch: Record<string, unknown>) => saveBoatBookingSettingsAction({ boatId, patch });

  return (
    <GlassPanel title="Booking rules" rows className={className}>
      <div className="flex flex-col">
        <EditRow
          label="Region"
          value={
            v.regionId ? (
              regionNameIn(regions, v.regionId)
            ) : (
              <span className="text-warning">Not set</span>
            )
          }
          initial={v.regionId ?? ""}
          onSave={(regionId) => save({ regionId: regionId || null })}
          edit={(draft, set) => (
            <Select value={draft} onValueChange={set}>
              <SelectTrigger aria-label="Region">
                <SelectValue placeholder="Pick a region" />
              </SelectTrigger>
              <SelectContent>
                {pickableRegions(regions, v.regionId).map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
        <EditRow
          label="Guests"
          value={`Up to ${v.capacity}`}
          initial={String(v.capacity)}
          onSave={(text) => save({ capacity: Number(text) })}
          edit={(draft, set) => (
            <RowField label="Guest limit">
              <Input
                inputMode="numeric"
                value={draft}
                onChange={(e) => set(e.target.value)}
                className="tabular-nums"
              />
            </RowField>
          )}
        />
        <EditRow
          label="Minimum"
          value={v.minRentalHours ? hoursText(v.minRentalHours) : "No minimum"}
          initial={v.minRentalHours == null ? "" : String(v.minRentalHours)}
          onSave={(text) => save({ minRentalHours: wholeOrNull(text) })}
          edit={(draft, set) => (
            <RowField label="Hours, empty for no minimum">
              <Input
                inputMode="numeric"
                value={draft}
                onChange={(e) => set(e.target.value)}
                className="tabular-nums"
              />
            </RowField>
          )}
        />
        <EditRow
          label="Notice"
          value={v.advanceNoticeHours ? hoursText(v.advanceNoticeHours) : "None needed"}
          initial={v.advanceNoticeHours == null ? "" : String(v.advanceNoticeHours)}
          onSave={(text) => save({ advanceNoticeHours: wholeOrNull(text) })}
          edit={(draft, set) => (
            <RowField label="Hours before a trip starts, empty for none">
              <Input
                inputMode="numeric"
                value={draft}
                onChange={(e) => set(e.target.value)}
                className="tabular-nums"
              />
            </RowField>
          )}
        />
        <EditRow
          label="Turnaround"
          value={minutesText(v.turnaroundMinutes)}
          initial={String(v.turnaroundMinutes)}
          onSave={(text) => save({ turnaroundMinutes: Number(text) })}
          edit={(draft, set) => (
            <RowField label="Minutes blocked after every trip and block, for cleaning and fuel">
              <Input
                inputMode="numeric"
                value={draft}
                onChange={(e) => set(e.target.value)}
                className="tabular-nums"
              />
            </RowField>
          )}
        />
        <HoursRow
          start={v.operatingStartMinute}
          end={v.operatingEndMinute}
          onSave={(startMinute, endMinute) =>
            save({ operatingStartMinute: startMinute, operatingEndMinute: endMinute })
          }
        />
        <InstantBookRow
          boatId={boatId}
          instantBook={v.instantBook}
          ownerApproval={v.ownerApproval}
        />
        {ownerIsHouse ? null : (
          <EditRow
            label="Owner approval"
            value={OWNER_APPROVAL_CHOICES.find((c) => c.value === v.ownerApproval)?.label}
            initial={v.ownerApproval}
            onSave={async (next) => {
              const refused = instantBookApprovalError({
                instantBook: v.instantBook,
                ownerApproval: next,
              });
              return refused ? { success: false, error: refused } : save({ ownerApproval: next });
            }}
            edit={(draft, set) => (
              <SegmentedPills
                label="Owner approval"
                size="sm"
                className="w-fit"
                options={OWNER_APPROVAL_CHOICES}
                value={draft}
                onChange={set}
              />
            )}
          />
        )}
      </div>
    </GlassPanel>
  );
}

interface HoursDraft {
  anyTime: boolean;
  opens: string;
  closes: string;
  /** Trips may end at midnight (1440), which a time input can't show. */
  midnight: boolean;
}

function HoursRow({
  start,
  end,
  onSave,
}: {
  start: number | null;
  end: number | null;
  onSave: (
    start: number | null,
    end: number | null
  ) => ReturnType<typeof saveBoatBookingSettingsAction>;
}) {
  const initial: HoursDraft = {
    anyTime: start === null,
    opens: minuteToTime(start) || "08:00",
    closes: end === 1440 ? "20:00" : minuteToTime(end) || "20:00",
    midnight: end === 1440,
  };
  return (
    <EditRow
      label="Hours"
      value={hoursLabel(start, end)}
      initial={initial}
      onSave={async (d) => {
        if (d.anyTime) return onSave(null, null);
        const opens = timeToMinute(d.opens);
        const closes = d.midnight ? 1440 : timeToMinute(d.closes);
        if (opens === null || closes === null)
          return { success: false, error: "Pick when trips can start and must end." };
        return onSave(opens, closes);
      }}
      edit={(d, set) => (
        <div className="flex flex-col gap-3">
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Switch checked={d.anyTime} onCheckedChange={(anyTime) => set({ ...d, anyTime })} />
            Any time of day
          </label>
          {d.anyTime ? null : (
            <div className="grid grid-cols-2 gap-3">
              <RowField label="Trips start from">
                <Input
                  type="time"
                  value={d.opens}
                  onChange={(e) => set({ ...d, opens: e.target.value })}
                  className="tabular-nums"
                />
              </RowField>
              <RowField label="And end by">
                <Input
                  type="time"
                  value={d.closes}
                  disabled={d.midnight}
                  onChange={(e) => set({ ...d, closes: e.target.value })}
                  className="tabular-nums"
                />
              </RowField>
              <label className="col-span-2 flex items-center gap-2 text-sm text-muted-foreground">
                <Switch
                  checked={d.midnight}
                  onCheckedChange={(midnight) => set({ ...d, midnight })}
                />
                Trips may end at midnight
              </label>
            </div>
          )}
        </div>
      )}
    />
  );
}

/** A row that saves the moment it's changed, with its error on the row. */
function useInstantSave(boatId: string) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = (patch: Record<string, unknown>) =>
    start(async () => {
      setError(null);
      const result = await saveBoatBookingSettingsAction({ boatId, patch });
      if (result.success) router.refresh();
      else setError(saveError(result));
    });
  return { error, setError, pending, save };
}

function InstantBookRow({
  boatId,
  instantBook,
  ownerApproval,
}: {
  boatId: string;
  instantBook: boolean;
  ownerApproval: OwnerApproval;
}) {
  const { error, setError, pending, save } = useInstantSave(boatId);
  return (
    <div className="border-b border-glass-border last:border-b-0">
      <InfoRow
        label="Instant book"
        value={
          <>
            {pending ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : null}
            {instantBook ? "On" : "Off"}
          </>
        }
        action={
          // The pencil's column, so the value lines up with the rows around it.
          <span className="grid w-8 shrink-0 place-items-center">
            <Switch
              checked={instantBook}
              disabled={pending}
              aria-label="Instant book"
              onCheckedChange={(on) => {
                const refused = instantBookApprovalError({ instantBook: on, ownerApproval });
                if (refused) setError(refused);
                else save({ instantBook: on });
              }}
            />
          </span>
        }
        className="border-b-0"
      />
      {error ? <p className="pb-3 text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
