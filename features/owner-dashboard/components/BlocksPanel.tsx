"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarOff, Loader2 } from "lucide-react";
import { formatInTimeZone } from "date-fns-tz";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Switch } from "@/shared/components/ui/switch";
import { Textarea } from "@/shared/components/ui/textarea";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { blockMyDatesAction, unblockMyDatesAction } from "../owner.actions";
import { BLOCK_KIND_LABELS, OWNER_BLOCK_KINDS } from "../owner-presentation";
import type { OwnerBlock } from "../owner.types";

type OwnerBlockKind = (typeof OWNER_BLOCK_KINDS)[number];

/** "Sat, Jul 4" or "Sat, Jul 4 – Mon, Jul 6", with times when it isn't whole days. */
function blockWhen(b: OwnerBlock, timezone: string): string {
  const day = (d: Date) => formatInTimeZone(d, timezone, "EEE, MMM d");
  const time = (d: Date) => formatInTimeZone(d, timezone, "h:mm a");
  const midnight = (d: Date) => formatInTimeZone(d, timezone, "HH:mm") === "00:00";
  const lastMoment = new Date(b.endsAt.getTime() - 1);
  if (midnight(b.startsAt) && midnight(b.endsAt)) {
    const first = day(b.startsAt);
    const last = day(lastMoment);
    return first === last ? first : `${first} – ${last}`;
  }
  return day(b.startsAt) === day(lastMoment)
    ? `${day(b.startsAt)}, ${time(b.startsAt)} – ${time(b.endsAt)}`
    : `${day(b.startsAt)} ${time(b.startsAt)} – ${day(b.endsAt)} ${time(b.endsAt)}`;
}

const EMPTY = {
  kind: "OWNER_USE" as OwnerBlockKind,
  fromDate: "",
  toDate: "",
  allDay: true,
  fromTime: "09:00",
  toTime: "17:00",
  note: "",
};

/**
 * Blocked dates on one boat: owner use or maintenance, whole days or from
 * one time to another, on the boat's clock. Owners and managers both block
 * dates (rule 11.5). A block the KOS team set stays until the team lifts it.
 */
export function BlocksPanel({
  boatId,
  timezone,
  blocks,
  className,
}: {
  boatId: string;
  /** The boat's zone: every date here is on its clock. */
  timezone: string;
  blocks: OwnerBlock[];
  className?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const today = formatInTimeZone(new Date(), timezone, "yyyy-MM-dd");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      const result = await blockMyDatesAction({
        boatId,
        kind: form.kind,
        fromDate: form.fromDate,
        toDate: form.toDate || form.fromDate,
        allDay: form.allDay,
        fromTime: form.allDay ? null : form.fromTime,
        toTime: form.allDay ? null : form.toTime,
        note: form.note,
      });
      if (!result.success) {
        if (result.fieldErrors) setErrors(result.fieldErrors);
        else setFormError(result.error ?? "Those dates couldn't be blocked.");
        return;
      }
      toast({ title: result.message ?? "Dates blocked" });
      setOpen(false);
      setForm(EMPTY);
      router.refresh();
    });
  }

  function remove(blockId: string) {
    startTransition(async () => {
      const result = await unblockMyDatesAction(blockId);
      setRemoving(null);
      if (!result.success) {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: result.message ?? "Block removed" });
      router.refresh();
    });
  }

  const err = (key: string) => errors[key]?.[0];

  return (
    <GlassPanel
      title="Blocked dates"
      className={className}
      aside={
        open ? null : (
          <Button
            variant="glass"
            className="h-9 gap-1.5 border-0 px-4"
            onClick={() => {
              setForm({ ...EMPTY, fromDate: today, toDate: today });
              setErrors({});
              setFormError(null);
              setOpen(true);
            }}
          >
            <CalendarOff className="size-4" />
            Block dates
          </Button>
        )
      }
    >
      {open ? (
        <form
          onSubmit={submit}
          className="grid gap-4 rounded-2xl bg-glass-inset p-4 ring-1 ring-glass-border ring-inset"
        >
          <div role="radiogroup" aria-label="What it's for" className="flex flex-wrap gap-2">
            {OWNER_BLOCK_KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                role="radio"
                aria-checked={form.kind === kind}
                onClick={() => setForm({ ...form, kind })}
                className={cn(
                  "h-9 rounded-full px-4 text-sm font-medium transition-colors",
                  form.kind === kind
                    ? "bg-foreground/15 text-foreground"
                    : "bg-glass text-muted-foreground hover:text-foreground"
                )}
              >
                {BLOCK_KIND_LABELS[kind]}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm">
              <span className="text-muted-foreground">From</span>
              <Input
                id="block-from"
                type="date"
                min={today}
                value={form.fromDate}
                onChange={(e) =>
                  setForm({
                    ...form,
                    fromDate: e.target.value,
                    toDate:
                      form.toDate && form.toDate >= e.target.value ? form.toDate : e.target.value,
                  })
                }
              />
              {err("fromDate") ? (
                <span className="text-xs text-destructive">{err("fromDate")}</span>
              ) : null}
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-muted-foreground">To (included)</span>
              <Input
                id="block-to"
                type="date"
                min={form.fromDate || today}
                value={form.toDate}
                onChange={(e) => setForm({ ...form, toDate: e.target.value })}
              />
              {err("toDate") ? (
                <span className="text-xs text-destructive">{err("toDate")}</span>
              ) : null}
            </label>
          </div>
          <label className="flex items-center justify-between gap-4 text-sm">
            <span className="text-foreground">All day</span>
            <Switch
              checked={form.allDay}
              onCheckedChange={(allDay) => setForm({ ...form, allDay })}
            />
          </label>
          {form.allDay ? null : (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm">
                <span className="text-muted-foreground">Starts at</span>
                <Input
                  id="block-from-time"
                  type="time"
                  value={form.fromTime}
                  onChange={(e) => setForm({ ...form, fromTime: e.target.value })}
                />
                {err("fromTime") ? (
                  <span className="text-xs text-destructive">{err("fromTime")}</span>
                ) : null}
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-muted-foreground">Ends at</span>
                <Input
                  id="block-to-time"
                  type="time"
                  value={form.toTime}
                  onChange={(e) => setForm({ ...form, toTime: e.target.value })}
                />
                {err("toTime") ? (
                  <span className="text-xs text-destructive">{err("toTime")}</span>
                ) : null}
              </label>
            </div>
          )}
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Note for the KOS team (optional)</span>
            <Textarea
              id="block-note"
              rows={2}
              maxLength={500}
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              placeholder="Family weekend, engine service…"
            />
          </label>
          {formError ? <p className="text-sm text-destructive">{formError}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              className="rounded-full px-5"
              disabled={pending || !form.fromDate}
            >
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              Block these dates
            </Button>
            <Button
              type="button"
              variant="glass"
              className="border-0"
              disabled={pending}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {blocks.length === 0 ? (
        open ? null : (
          <p className="text-sm text-muted-foreground">
            Nothing blocked. Block dates for your own use or maintenance, and guests can&apos;t book
            them.
          </p>
        )
      ) : (
        <ul className="-mx-5 -mb-5 divide-y divide-glass-border border-t border-glass-border">
          {blocks.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{blockWhen(b, timezone)}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {[BLOCK_KIND_LABELS[b.kind], b.note].filter(Boolean).join(" · ")}
                </p>
              </div>
              {b.canRemove ? (
                removing === b.id ? (
                  <span className="flex items-center gap-2">
                    <Button
                      variant="destructive"
                      className="h-8 rounded-full px-3 text-xs"
                      disabled={pending}
                      onClick={() => remove(b.id)}
                    >
                      {pending ? <Loader2 className="size-3.5 animate-spin" /> : null}
                      Remove
                    </Button>
                    <Button
                      variant="glass"
                      className="h-8 border-0 px-3 text-xs"
                      disabled={pending}
                      onClick={() => setRemoving(null)}
                    >
                      Keep
                    </Button>
                  </span>
                ) : (
                  <Button
                    variant="glass"
                    className="h-8 border-0 px-3 text-xs"
                    onClick={() => setRemoving(b.id)}
                  >
                    Remove
                  </Button>
                )
              ) : (
                <span className="text-xs text-muted-foreground">Set by KOS</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </GlassPanel>
  );
}
