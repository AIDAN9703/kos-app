"use client";

import { useState } from "react";
import Link from "next/link";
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
import { CAMPAIGNS_PATH } from "./suite-words";

const DAY_ID = "plan-day";

export interface PlannedDraft {
  id: string;
  label: string;
  /** Null for one with no day yet. */
  day: LocalDate | null;
}

/** The day a draft is planned for: a note on the calendar, which sends nothing. */
export function PlanDayDialog({
  draft,
  now,
  onClose,
  onSaved,
}: {
  draft: PlannedDraft;
  now: Date;
  onClose: () => void;
  onSaved: (day: LocalDate | null) => void;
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
    toast({ title: to ? `Planned for ${localDayWords(to, now)}` : "It has no day now" });
    onSaved(to);
    router.refresh();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="line-clamp-2 break-words">{draft.label}</DialogTitle>
          <DialogDescription>
            The day is only a plan. It won&apos;t go out until you review and send it.
          </DialogDescription>
        </DialogHeader>
        <Field label="Day" htmlFor={DAY_ID} error={error}>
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
          {draft.day === null ? (
            <Button asChild variant="glass" size="pill">
              <Link href={`${CAMPAIGNS_PATH}/${draft.id}`}>Open it</Link>
            </Button>
          ) : (
            <Button variant="glass" size="pill" disabled={saving} onClick={() => void save(null)}>
              Take it off the calendar
            </Button>
          )}
          <Button
            size="pill"
            disabled={saving || day === null || day === draft.day}
            onClick={() => void save(day)}
          >
            {saving ? "Saving…" : "Save the day"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
