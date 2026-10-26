"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { saveBoatBookingSettingsAction } from "@/features/boats/boat-rates.actions";
import {
  centsToDollarsInput,
  dollarsToCentsInput,
  minuteToTime,
  timeToMinute,
} from "@/features/boats/boat-presentation";
import { pickableRegions } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/components/ui/select";
import { Switch } from "@/shared/components/ui/switch";
import { localDate } from "@/shared/domain/local-time";
import type { RegionId } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";

/** The booking columns the form edits, as the boat has them now. */
export interface BookingSettingsValues {
  active: boolean;
  instantBook: boolean;
  regionId: RegionId | null;
  capacity: number;
  markupPercent: number;
  cleaningFeeCents: number | null;
  minRentalHours: number | null;
  advanceNoticeHours: number | null;
  turnaroundMinutes: number;
  operatingStartMinute: number | null;
  operatingEndMinute: number | null;
  insuranceExpiry: Date | null;
}

interface Draft {
  active: boolean;
  instantBook: boolean;
  regionId: RegionId | "";
  capacity: string;
  markupPercent: string;
  cleaningFee: string;
  minRentalHours: string;
  advanceNoticeHours: string;
  turnaroundMinutes: string;
  anyTime: boolean;
  opensAt: string;
  closesAt: string;
  /** Trips may end at midnight (1440), which a time input can't show. */
  closesAtMidnight: boolean;
  insuranceExpiry: string;
}

function draftFrom(v: BookingSettingsValues, timezone: string): Draft {
  return {
    active: v.active,
    instantBook: v.instantBook,
    regionId: v.regionId ?? "",
    capacity: String(v.capacity),
    markupPercent: String(v.markupPercent),
    cleaningFee: centsToDollarsInput(v.cleaningFeeCents),
    minRentalHours: v.minRentalHours == null ? "" : String(v.minRentalHours),
    advanceNoticeHours: v.advanceNoticeHours == null ? "" : String(v.advanceNoticeHours),
    turnaroundMinutes: String(v.turnaroundMinutes),
    anyTime: v.operatingStartMinute === null,
    opensAt: minuteToTime(v.operatingStartMinute) || "08:00",
    // A time input stops at 23:59: midnight (1440) is its own choice.
    closesAt: v.operatingEndMinute === 1440 ? "20:00" : minuteToTime(v.operatingEndMinute) || "20:00",
    closesAtMidnight: v.operatingEndMinute === 1440,
    insuranceExpiry: v.insuranceExpiry ? localDate(v.insuranceExpiry, timezone) : "",
  };
}

const optionalWhole = (text: string): number | null => (text.trim() === "" ? null : Number(text));

/** The fields that show their own error; any other field's error shows under the form. */
const FIELDS_WITH_ERRORS = new Set([
  "regionId",
  "capacity",
  "markupPercent",
  "cleaningFeeCents",
  "minRentalHours",
  "advanceNoticeHours",
  "turnaroundMinutes",
  "insuranceExpiry",
  "operatingStartMinute",
]);

/**
 * The boat's booking settings: live, Instant Book, region, passenger limit,
 * markup, cleaning fee, minimum hours, notice, turnaround, operating hours
 * and insurance. Saving sends only what changed. A new markup moves the guest
 * prices that follow the owner's net; a new turnaround re-pads the boat's
 * trips and blocks.
 */
export function BookingSettingsForm({
  boatId,
  values,
  timezone,
  awaitingSetup,
  regions,
}: {
  boatId: string;
  values: BookingSettingsValues;
  timezone: string;
  /** An owner's listing staff haven't turned on yet. */
  awaitingSetup: boolean;
  /** The region list: the active ones are offered, and the boat's own even when it's off. */
  regions: RegionChoice[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const initial = useMemo(() => draftFrom(values, timezone), [values, timezone]);
  const [draft, setDraft] = useState<Draft>(initial);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  /** The fields that changed, in the door's shape; a string when something can't be read. */
  function patch(): Record<string, unknown> | string {
    const out: Record<string, unknown> = {};
    if (draft.active !== initial.active) out.active = draft.active;
    if (draft.instantBook !== initial.instantBook) out.instantBook = draft.instantBook;
    if (draft.regionId !== initial.regionId) out.regionId = draft.regionId || null;
    const numbers: [keyof Draft, string, boolean][] = [
      ["capacity", "capacity", false],
      ["markupPercent", "markupPercent", false],
      ["minRentalHours", "minRentalHours", true],
      ["advanceNoticeHours", "advanceNoticeHours", true],
      ["turnaroundMinutes", "turnaroundMinutes", false],
    ];
    for (const [key, field, optional] of numbers) {
      if (draft[key] === initial[key]) continue;
      const value = optional ? optionalWhole(String(draft[key])) : Number(draft[key]);
      if (value !== null && !Number.isFinite(value)) return "Check the highlighted numbers.";
      out[field] = value;
    }
    if (draft.cleaningFee !== initial.cleaningFee) {
      const cents = dollarsToCentsInput(draft.cleaningFee);
      if (cents !== null && Number.isNaN(cents)) return "The cleaning fee is a dollar amount.";
      out.cleaningFeeCents = cents;
    }
    const hoursChanged =
      draft.anyTime !== initial.anyTime ||
      (!draft.anyTime &&
        (draft.opensAt !== initial.opensAt ||
          draft.closesAt !== initial.closesAt ||
          draft.closesAtMidnight !== initial.closesAtMidnight));
    if (hoursChanged) {
      if (draft.anyTime) {
        out.operatingStartMinute = null;
        out.operatingEndMinute = null;
      } else {
        const opens = timeToMinute(draft.opensAt);
        const closes = draft.closesAtMidnight ? 1440 : timeToMinute(draft.closesAt);
        if (opens === null || closes === null) return "Pick when trips can start and must end.";
        out.operatingStartMinute = opens;
        out.operatingEndMinute = closes;
      }
    }
    if (draft.insuranceExpiry !== initial.insuranceExpiry) out.insuranceExpiry = draft.insuranceExpiry || null;
    return out;
  }

  const pendingPatch = patch();
  const dirty = typeof pendingPatch === "string" || Object.keys(pendingPatch).length > 0;

  function save() {
    const p = patch();
    if (typeof p === "string") {
      setFormError(p);
      return;
    }
    if (Object.keys(p).length === 0) return;
    setFormError(null);
    setErrors({});
    startTransition(async () => {
      const result = await saveBoatBookingSettingsAction({ boatId, patch: p });
      if (result.success) {
        toast({ title: "Booking settings saved" });
        router.refresh();
      } else {
        const fieldErrors = result.fieldErrors ?? {};
        const unshown = Object.entries(fieldErrors).find(([k]) => !FIELDS_WITH_ERRORS.has(k))?.[1][0];
        setFormError(unshown ?? result.error ?? "Couldn't save the booking settings.");
        setErrors(fieldErrors);
      }
    });
  }

  const fieldError = (key: string) =>
    errors[key]?.[0] ? <p className="text-xs text-destructive">{errors[key][0]}</p> : null;

  return (
    <div className="space-y-5">
      {awaitingSetup ? (
        <p className="rounded-xl bg-glass-inset px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
          Its owner listed this boat. Check the region, rates and markup, then turn it on: that puts it live.
        </p>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-2">
        <ToggleRow
          label="Live on the site"
          hint={draft.regionId ? "Guests can find and book it." : "Needs a region first."}
          checked={draft.active}
          onChange={(v) => set("active", v)}
        />
        <ToggleRow
          label="Instant Book"
          hint="Guests book and pay without waiting for a quote."
          checked={draft.instantBook}
          onChange={(v) => set("instantBook", v)}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Region" error={fieldError("regionId")}>
          <Select value={draft.regionId || undefined} onValueChange={(v) => set("regionId", v as RegionId)}>
            <SelectTrigger className="h-10 rounded-xl">
              <SelectValue placeholder="Pick a region" />
            </SelectTrigger>
            <SelectContent>
              {pickableRegions(regions, values.regionId).map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">Sets the boat&apos;s clock for every trip.</p>
        </Field>
        <Field label="Passenger limit" error={fieldError("capacity")}>
          <NumberField value={draft.capacity} onChange={(v) => set("capacity", v)} suffix="guests" />
        </Field>
        <Field label="Markup on the owner's net" error={fieldError("markupPercent")}>
          <NumberField value={draft.markupPercent} onChange={(v) => set("markupPercent", v)} suffix="%" />
          <p className="text-xs text-muted-foreground">Guest prices that follow the net move with it.</p>
        </Field>
        <Field label="Cleaning fee" error={fieldError("cleaningFeeCents")}>
          <NumberField value={draft.cleaningFee} onChange={(v) => set("cleaningFee", v)} prefix="$" placeholder="None" decimal />
        </Field>
        <Field label="Minimum trip" error={fieldError("minRentalHours")}>
          <NumberField value={draft.minRentalHours} onChange={(v) => set("minRentalHours", v)} suffix="hours" placeholder="No minimum" />
        </Field>
        <Field label="Advance notice" error={fieldError("advanceNoticeHours")}>
          <NumberField value={draft.advanceNoticeHours} onChange={(v) => set("advanceNoticeHours", v)} suffix="hours" placeholder="None" />
        </Field>
        <Field label="Turnaround after each trip" error={fieldError("turnaroundMinutes")}>
          <NumberField value={draft.turnaroundMinutes} onChange={(v) => set("turnaroundMinutes", v)} suffix="min" />
          <p className="text-xs text-muted-foreground">Blocked after every trip and block, for cleaning and fuel.</p>
        </Field>
        <Field label="Insurance expires" error={fieldError("insuranceExpiry")}>
          <Input
            type="date"
            value={draft.insuranceExpiry}
            onChange={(e) => set("insuranceExpiry", e.target.value)}
            className="h-10 rounded-xl"
          />
          <p className="text-xs text-muted-foreground">Trips can&apos;t be booked after it runs out.</p>
        </Field>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <Label className="text-sm">Operating hours</Label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Any time
            <Switch checked={draft.anyTime} onCheckedChange={(v) => set("anyTime", v)} />
          </label>
        </div>
        {draft.anyTime ? (
          <p className="text-xs text-muted-foreground">Trips can start and end at any hour.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            Trips start from
            <Input type="time" value={draft.opensAt} onChange={(e) => set("opensAt", e.target.value)} className="h-9 w-32 rounded-xl" />
            and end by
            {draft.closesAtMidnight ? (
              <span className="inline-flex h-9 w-32 items-center rounded-xl bg-glass-inset px-3 text-foreground">Midnight</span>
            ) : (
              <Input type="time" value={draft.closesAt} onChange={(e) => set("closesAt", e.target.value)} className="h-9 w-32 rounded-xl" />
            )}
            <label className="flex items-center gap-2 text-xs">
              Midnight
              <Switch checked={draft.closesAtMidnight} onCheckedChange={(v) => set("closesAtMidnight", v)} />
            </label>
          </div>
        )}
        {fieldError("operatingStartMinute")}
      </div>

      {formError ? <p className="text-sm text-destructive">{formError}</p> : null}

      <div className="flex items-center justify-end gap-2">
        {dirty ? (
          <Button
            type="button"
            variant="ghost"
            className="rounded-full"
            onClick={() => {
              setDraft(initial);
              setErrors({});
              setFormError(null);
            }}
            disabled={pending}
          >
            Undo changes
          </Button>
        ) : null}
        <Button type="button" className="rounded-full px-5 font-semibold" onClick={save} disabled={!dirty || pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : "Save booking settings"}
        </Button>
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3 rounded-2xl bg-glass-inset px-3.5 py-3">
      <span className="min-w-0">
        <span className="block text-sm font-medium text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} className="mt-0.5" />
    </label>
  );
}

function Field({ label, error, children }: { label: string; error?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-sm">{label}</Label>
      {children}
      {error}
    </div>
  );
}

function NumberField({
  value,
  onChange,
  prefix,
  suffix,
  placeholder,
  decimal = false,
}: {
  value: string;
  onChange: (value: string) => void;
  prefix?: string;
  suffix?: string;
  placeholder?: string;
  decimal?: boolean;
}) {
  return (
    <div className="relative">
      {prefix ? (
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
          {prefix}
        </span>
      ) : null}
      <Input
        inputMode={decimal ? "decimal" : "numeric"}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={cn("h-10 rounded-xl tabular-nums", prefix && "pl-7", suffix && "pr-16")}
      />
      {suffix ? (
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">
          {suffix}
        </span>
      ) : null}
    </div>
  );
}
