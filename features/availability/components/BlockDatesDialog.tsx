"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { addBoatBlockAction } from "@/features/availability/actions/blocks.actions";
import { BLOCK_KIND_OPTIONS, timeToMinute } from "@/features/boats/boat-presentation";
import { SegmentedPills } from "@/shared/admin/filters";
import type { ActionResponse } from "@/shared/lib/types/types";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { Switch } from "@/shared/components/ui/switch";
import { Textarea } from "@/shared/components/ui/textarea";
import { addDays, atLocalMinutes, localDate, type LocalDate } from "@/shared/domain/local-time";
import type { BlockKind } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";

/**
 * Block a boat's dates (staff). Times are on the boat's clock, whatever the
 * viewer's is. The block is padded by the boat's turnaround like any busy
 * time, and refused when a trip, a hold or another block is there.
 */
/**
 * Who saves the block, and the kinds offered: staff's door and all four by
 * default; the owner portal passes its own (Using it, Maintenance, Blocked).
 */
export interface BlockDoor {
  save: (input: {
    boatId: string;
    kind: BlockKind;
    startsAt: string;
    endsAt: string;
    note: string | null;
  }) => Promise<ActionResponse<unknown>>;
  kinds: readonly { kind: BlockKind; label: string }[];
}

export const STAFF_BLOCK_DOOR: BlockDoor = { save: addBoatBlockAction, kinds: BLOCK_KIND_OPTIONS };

export function BlockDatesDialog({
  boatId,
  boatName,
  timezone,
  open,
  onOpenChange,
  initialFrom,
  initialTo,
  door = STAFF_BLOCK_DOOR,
}: {
  boatId: string;
  boatName: string;
  timezone: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The days to start with (the Calendar's drag across a row); today when left out. */
  initialFrom?: LocalDate;
  initialTo?: LocalDate;
  door?: BlockDoor;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle>Block dates</DialogTitle>
          <DialogDescription>
            {boatName} can&apos;t be booked then. Times are on the boat&apos;s clock (
            {timezone.replace(/_/g, " ")}).
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <BlockForm
            boatId={boatId}
            timezone={timezone}
            initialFrom={initialFrom}
            initialTo={initialTo}
            door={door}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function BlockForm({
  boatId,
  timezone,
  initialFrom,
  initialTo,
  door,
  onDone,
}: {
  boatId: string;
  timezone: string;
  initialFrom?: LocalDate;
  initialTo?: LocalDate;
  door: BlockDoor;
  onDone: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const today = localDate(new Date(), timezone);
  const [kind, setKind] = useState<BlockKind>(
    door.kinds.some((k) => k.kind === "MAINTENANCE") ? "MAINTENANCE" : door.kinds[0].kind
  );
  const [allDay, setAllDay] = useState(true);
  const [startDate, setStartDate] = useState<LocalDate>(initialFrom ?? today);
  const [endDate, setEndDate] = useState<LocalDate>(initialTo ?? initialFrom ?? today);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function blockWindow(): { startsAt: Date; endsAt: Date } | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return null;
    if (allDay) {
      return {
        startsAt: atLocalMinutes(startDate, 0, timezone),
        endsAt: atLocalMinutes(addDays(endDate, 1), 0, timezone),
      };
    }
    const start = timeToMinute(startTime);
    const end = timeToMinute(endTime);
    if (start === null || end === null) return null;
    return {
      startsAt: atLocalMinutes(startDate, start, timezone),
      endsAt: atLocalMinutes(endDate, end, timezone),
    };
  }

  function submit() {
    const w = blockWindow();
    if (!w) {
      setError("Pick the dates and times.");
      return;
    }
    if (w.endsAt.getTime() <= w.startsAt.getTime()) {
      setError("The block has to end after it starts.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await door.save({
        boatId,
        kind,
        startsAt: w.startsAt.toISOString(),
        endsAt: w.endsAt.toISOString(),
        note: note.trim() || null,
      });
      if (!result.success) {
        setError(result.error ?? "Couldn't block those dates.");
        return;
      }
      toast({ title: "Dates blocked" });
      onDone();
      router.refresh();
    });
  }

  return (
    // min-w-0: the dialog is a grid, so the kind pills scroll in their row instead of widening it.
    <div className="min-w-0 space-y-4">
      <Field label="What it's for">
        {/* A phone scrolls the pills in their own row, not the dialog. */}
        <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
          <SegmentedPills
            label="Block kind"
            size="sm"
            options={door.kinds.map((o) => ({ value: o.kind, label: o.label }))}
            value={kind}
            onChange={(v) => setKind(v)}
          />
        </div>
      </Field>

      <label className="flex items-center justify-between gap-3 text-sm font-medium text-foreground">
        All day
        <Switch checked={allDay} onCheckedChange={setAllDay} />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <Field label="From" htmlFor="block-start">
          <Input
            id="block-start"
            type="date"
            value={startDate}
            min={today}
            onChange={(e) => {
              setStartDate(e.target.value);
              if (e.target.value > endDate) setEndDate(e.target.value);
            }}
          />
          {!allDay ? (
            <Input
              type="time"
              aria-label="Start time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
            />
          ) : null}
        </Field>
        <Field label={allDay ? "Through" : "Until"} htmlFor="block-end">
          <Input
            id="block-end"
            type="date"
            value={endDate}
            min={startDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
          {!allDay ? (
            <Input
              type="time"
              aria-label="End time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
            />
          ) : null}
        </Field>
      </div>

      <Field label="Note (team only)" htmlFor="block-note" optional>
        <Textarea
          id="block-note"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Engine service at the yard"
        />
      </Field>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <DialogFooter className="gap-2">
        <Button
          type="button"
          variant="glass"
          className="border-0 px-5"
          onClick={onDone}
          disabled={pending}
        >
          Cancel
        </Button>
        <Button
          type="button"
          className="rounded-full px-5 font-semibold"
          onClick={submit}
          disabled={pending}
        >
          {pending ? <Loader2 className="size-4 animate-spin" /> : "Block dates"}
        </Button>
      </DialogFooter>
    </div>
  );
}
