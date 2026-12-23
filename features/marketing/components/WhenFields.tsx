"use client";

import { DatePicker } from "@/shared/components/ui/date-picker";
import { Field } from "@/shared/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { SEND_TIMES, whenProblem, type CampaignWhen } from "./campaign-when";
import { Choices } from "./choices";

/**
 * The fourth step of a draft: right after it's reviewed, or on a day and at a time. What's wrong
 * with one shows under it once it's picked; until then the step's heading asks for it.
 */
export function WhenFields({
  when,
  onChange,
  now,
  dayError,
}: {
  when: CampaignWhen;
  onChange: (when: CampaignWhen) => void;
  now: Date;
  /** Why the day couldn't be put on the calendar. */
  dayError: string | null;
}) {
  const problem = whenProblem(when, now);
  const wrongDay =
    (when.day !== null && problem?.field === "send-day" ? problem.message : null) ?? dayError;
  const wrongTime =
    when.minutes !== null && problem?.field === "send-time" ? problem.message : null;
  return (
    <>
      <Choices
        id="send-when"
        label="When it goes"
        value={when.later ? "later" : "now"}
        onChange={(picked) => onChange({ ...when, later: picked === "later" })}
        options={[
          { value: "now", content: <span className="font-semibold">Right after I review it</span> },
          { value: "later", content: <span className="font-semibold">On a day I pick</span> },
        ]}
      />
      {when.later ? (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label="Day" htmlFor="send-day" error={wrongDay}>
            <DatePicker
              id="send-day"
              value={when.day}
              onChange={(day) => onChange({ ...when, day })}
              invalid={wrongDay !== null}
              aria-describedby="send-day-message"
            />
          </Field>
          <Field label="Time in Miami" htmlFor="send-time" error={wrongTime}>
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
                <SelectValue placeholder="Pick a time" />
              </SelectTrigger>
              <SelectContent>
                {SEND_TIMES.map((t) => (
                  <SelectItem key={t.minutes} value={String(t.minutes)}>
                    {t.label}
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
