"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { monthName, timezoneLock } from "@/features/settings/domain/regions";
import { saveRegionAction } from "@/features/settings/regions.actions";
import type { RegionRow } from "@/features/settings/settings.types";
import { FormSheet } from "@/shared/components/FormSheet";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { TimezonePicker } from "./TimezonePicker";

const MONTH_NUMBERS = Array.from({ length: 12 }, (_, i) => i + 1);
const ALL_YEAR = "all";

function MonthSelect({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (month: number) => void;
}) {
  return (
    <Field label={label} htmlFor={id}>
      <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {MONTH_NUMBERS.map((m) => (
            <SelectItem key={m} value={String(m)}>
              {monthName(m)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** Adds a region (no `region`) or edits one. Mounted while it's open, so it starts from what's stored. */
export function RegionSheet({
  region,
  onClose,
}: {
  region: RegionRow | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [saving, startSaving] = useTransition();
  const [name, setName] = useState(region?.name ?? "");
  const [timezone, setTimezone] = useState(region?.timezone ?? TEAM_TIMEZONE);
  const [allYear, setAllYear] = useState(region?.seasonFrom == null);
  const [from, setFrom] = useState(region?.seasonFrom ?? 5);
  const [to, setTo] = useState(region?.seasonTo ?? 10);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);
  const lock = region ? timezoneLock(region) : null;

  function save() {
    startSaving(async () => {
      const result = await saveRegionAction({
        regionId: region?.id ?? null,
        name,
        timezone,
        seasonFrom: allYear ? null : from,
        seasonTo: allYear ? null : to,
      });
      if (result.success) {
        toast({ title: region ? `${name.trim()} saved` : `${name.trim()} added` });
        router.refresh();
        onClose();
        return;
      }
      setErrors(result.fieldErrors ?? {});
      setError(result.fieldErrors ? null : (result.error ?? "Couldn't save the region."));
    });
  }

  return (
    <FormSheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={region ? `Edit ${region.name}` : "New region"}
      description="An area where boats can sail on the same trip, on one clock."
      submitLabel={region ? "Save" : "Add region"}
      saving={saving}
      error={error}
      noValidate
      onSubmit={save}
    >
      <Field label="Name" htmlFor="region-name" error={errors.name?.[0]}>
        <Input
          id="region-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          aria-invalid={!!errors.name || undefined}
          aria-describedby="region-name-message"
          autoFocus={!region}
        />
      </Field>
      <Field label="Time zone" htmlFor="region-timezone" hint={lock} error={errors.timezone?.[0]}>
        <TimezonePicker
          id="region-timezone"
          value={timezone}
          onChange={setTimezone}
          disabled={lock !== null}
          invalid={!!errors.timezone}
        />
      </Field>
      <Field label="Season" htmlFor="region-season">
        <Select
          value={allYear ? ALL_YEAR : "months"}
          onValueChange={(v) => setAllYear(v === ALL_YEAR)}
        >
          <SelectTrigger id="region-season">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_YEAR}>All year</SelectItem>
            <SelectItem value="months">Certain months</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {allYear ? null : (
        <div className="grid grid-cols-2 gap-4">
          <MonthSelect
            id="region-season-from"
            label="First month"
            value={from}
            onChange={setFrom}
          />
          <MonthSelect id="region-season-to" label="Last month" value={to} onChange={setTo} />
        </div>
      )}
    </FormSheet>
  );
}
