"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { planCampaign } from "@/features/marketing/marketing.actions";
import { Button } from "@/shared/components/ui/button";
import { DatePicker } from "@/shared/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Field } from "@/shared/components/ui/field";
import type { LocalDate } from "@/shared/domain/local-time";
import { localDayWords } from "@/shared/domain/when-words";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { focusDay } from "./MonthGrid";

const DAY_ID = "plan-day";

export interface PlannedDraft {
  id: string;
  label: string;
  day: LocalDate;
}

/** The day a draft is planned for: a note on the calendar, which sends nothing. */
export function PlanDayDialog({
  draft,
  now,
  onClose,
}: {
  draft: PlannedDraft;
  now: Date;
  onClose: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [day, setDay] = useState(draft.day);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(to: LocalDate | null) {
    setSaving(true);
    setError(null);
    const result = await planCampaign({ campaignId: draft.id, day: to }).catch(() => null);
    setSaving(false);
    if (!result?.success) {
      return setError(result?.error ?? "Couldn't reach the server. Try again.");
    }
    toast({ title: to ? `Planned for ${localDayWords(to, now)}` : "Date removed" });
    onClose();
    router.refresh();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent
        className="sm:max-w-md"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          focusDay(draft.day);
        }}
      >
        <DialogHeader>
          <DialogTitle>Reschedule campaign</DialogTitle>
          <DialogDescription className="line-clamp-2 break-words">{draft.label}</DialogDescription>
        </DialogHeader>
        <Field
          label="Planned date"
          htmlFor={DAY_ID}
          hint="For planning only. The campaign isn't scheduled to send."
          error={error}
        >
          <DatePicker
            id={DAY_ID}
            value={day}
            invalid={error !== null}
            aria-describedby={`${DAY_ID}-message`}
            onChange={(to) => {
              setDay(to);
              setError(null);
            }}
          />
        </Field>
        <DialogFooter>
          <Button variant="glass" size="pill" disabled={saving} onClick={() => void save(null)}>
            Remove date
          </Button>
          <Button size="pill" disabled={saving || day === draft.day} onClick={() => void save(day)}>
            {saving ? "Saving…" : "Save date"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
