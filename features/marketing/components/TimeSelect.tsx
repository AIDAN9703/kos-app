"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { timesWith } from "./campaign-when";

const NONE = "none";

/** A time of day on the team's clock, every half hour. `none`: it can be left without one. */
export function TimeSelect({
  id,
  value,
  onChange,
  invalid,
  none,
}: {
  id: string;
  /** Minutes after midnight. */
  value: number | null;
  onChange: (minutes: number | null) => void;
  invalid: boolean;
  /** What no time is called, where it can be picked: "No time". */
  none?: string;
}) {
  return (
    <Select
      value={value !== null ? String(value) : none ? NONE : ""}
      onValueChange={(picked) => picked && onChange(picked === NONE ? null : Number(picked))}
    >
      <SelectTrigger id={id} aria-invalid={invalid} aria-describedby={`${id}-message`}>
        <SelectValue placeholder="Select a time" />
      </SelectTrigger>
      <SelectContent>
        {none ? <SelectItem value={NONE}>{none}</SelectItem> : null}
        {timesWith(value).map((t) => (
          <SelectItem key={t.minutes} value={String(t.minutes)}>
            {t.label} ET
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
