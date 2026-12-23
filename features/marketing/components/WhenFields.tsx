"use client";

import { SegmentedPills } from "@/shared/admin/filters";
import { DatePicker } from "@/shared/components/ui/date-picker";
import { Field } from "@/shared/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { SEND_TIMES, whenProblems, type CampaignWhen } from "./campaign-when";
import type { FieldError } from "./EmailFields";

/**
 * A draft's schedule: sent once it's reviewed, or on a date and at a time. What's wrong with one
 * shows under it once it's picked, and what's missing once Review and send asks for it (`errorOf`).
 */
export function WhenFields({
  when,
  onChange,
  now,
  dayError,
  errorOf,
}: {
  when: CampaignWhen;
  onChange: (when: CampaignWhen) => void;
  now: Date;
  /** Why the day couldn't be put on the calendar. */
  dayError: string | null;
  errorOf: FieldError;
}) {
  const problems = whenProblems(when, now);
  const wrong = (field: "send-day" | "send-time") =>
    errorOf(field) ?? problems.find((p) => p.field === field && !p.missing)?.message ?? null;
  const wrongDay = wrong("send-day") ?? dayError;
  const wrongTime = wrong("send-time");
  return (
    <>
      <SegmentedPills
        label="Schedule"
        value={when.later ? "later" : "now"}
        onChange={(picked) => onChange({ ...when, later: picked === "later" })}
        options={[
          { value: "now", label: "Send now" },
          { value: "later", label: "Schedule for later" },
        ]}
      />
      {when.later ? (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label="Date" htmlFor="send-day" error={wrongDay}>
            <DatePicker
              id="send-day"
              value={when.day}
              placeholder="Select a date"
              onChange={(day) => onChange({ ...when, day })}
              invalid={wrongDay !== null}
              aria-describedby="send-day-message"
            />
          </Field>
          <Field label="Time" htmlFor="send-time" error={wrongTime}>
            <Select
              value={when.minutes === null ? "" : String(when.minutes)}
              onValueChange={(minutes) =>
                minutes && onChange({ ...when, minutes: Number(minutes) })
              }
            >
              <SelectTrigger
                id="send-time"
                aria-invalid={wrongTime !== null}
                aria-describedby="send-time-message"
              >
                <SelectValue placeholder="Select a time" />
              </SelectTrigger>
              <SelectContent>
                {SEND_TIMES.map((t) => (
                  <SelectItem key={t.minutes} value={String(t.minutes)}>
                    {t.label} ET
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
      ) : null}
    </>
  );
}
