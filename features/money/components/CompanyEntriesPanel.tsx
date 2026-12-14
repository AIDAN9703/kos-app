"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { DollarField, inputToCents } from "@/features/trips/components/trip-page/fields";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import {
  monthOf,
  monthsEndingWith,
  shiftMonth,
  teamToday,
  type LocalMonth,
} from "@/shared/domain/local-time";
import { localDayWords, monthName, monthWords } from "@/shared/domain/when-words";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { formatCents, signedCents } from "@/shared/money/cents";
import { COMPANY_KIND_WORDS, companyCategoryWords } from "../domain/company-words";
import { changeCompanyRecurringAction, voidCompanyEntryAction } from "../money.actions";
import type { CompanyEntryVM } from "../money.types";
import { dayLabel, MoneyChip, MoneyList } from "./MoneyRow";

type Monthly = Extract<CompanyEntryVM, { every: "month" }>;
type Once = Extract<CompanyEntryVM, { every: "once" }>;

/** Overhead is money out: "−$2,000.00". */
const amount = (e: CompanyEntryVM) =>
  e.kind === "EXPENSE" ? signedCents(-e.cents) : formatCents(e.cents);

/** "Overhead · Rent · $2,000.00" */
const about = (e: CompanyEntryVM) =>
  `${COMPANY_KIND_WORDS[e.kind]} · ${companyCategoryWords(e.kind, e.category)} · ${formatCents(e.cents)}`;

/**
 * Financials' Other income and overhead for a month (a super admin's): the
 * monthly amounts that count in it, then what was entered on its days,
 * newest first. A row opens what can be done with it: a one-off is removed
 * (and added again to fix it, so no money row is ever edited); a monthly
 * amount changes from a month, or ends.
 */
export function CompanyEntriesPanel({
  entries,
  month,
}: {
  entries: CompanyEntryVM[];
  month: LocalMonth;
}) {
  const [open, setOpen] = useState<CompanyEntryVM | null>(null);
  return (
    <GlassPanel flush={entries.length > 0} title="Other income and overhead">
      {entries.length === 0 ? (
        <EmptyLine>Nothing entered for {monthName(month)}.</EmptyLine>
      ) : (
        <MoneyList>
          {entries.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => setOpen(e)}
                className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-5 py-3 text-left transition-colors outline-none hover:bg-glass-inset focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="min-w-0">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-semibold text-foreground">
                      {e.label}
                    </span>
                    {e.every === "month" ? <MoneyChip tone="neutral">Every month</MoneyChip> : null}
                  </span>
                  <span className="block truncate text-[13px] text-muted-foreground">
                    {[
                      e.every === "once" ? dayLabel(e.on, "MMM d") : null,
                      companyCategoryWords(e.kind, e.category),
                      e.addedBy,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="text-right text-sm font-semibold tabular-nums text-foreground">
                  {amount(e)}
                </span>
              </button>
            </li>
          ))}
        </MoneyList>
      )}
      {open?.every === "once" ? <RemoveDialog entry={open} onClose={() => setOpen(null)} /> : null}
      {open?.every === "month" ? (
        <MonthlyDialog entry={open} onClose={() => setOpen(null)} />
      ) : null}
    </GlassPanel>
  );
}

/** Runs an action, says how it went, and on success closes and reloads the page's figures. */
function useEntryAction(onClose: () => void) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const run = (send: () => Promise<ActionResponse<null>>, done: string) =>
    startTransition(async () => {
      const result = await send();
      if (!result.success) {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: done });
      onClose();
      router.refresh();
    });
  return { pending, run };
}

/** A one-off: what it was, and Remove with why. */
function RemoveDialog({ entry, onClose }: { entry: Once; onClose: () => void }) {
  const { pending, run } = useEntryAction(onClose);
  const [reason, setReason] = useState("Entered by mistake");
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => voidCompanyEntryAction({ entryId: entry.id, reason }),
              `Removed ${entry.label}.`
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>{entry.label}</DialogTitle>
            <DialogDescription>
              {about(entry)} on {localDayWords(entry.on, new Date())}
              {entry.addedBy ? `, added by ${entry.addedBy}` : ""}.
            </DialogDescription>
          </DialogHeader>
          <Field label="Why it's removed" htmlFor="company-void-reason">
            <Input
              id="company-void-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={200}
              disabled={pending}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="glass" size="pill" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              size="pill"
              disabled={pending || !reason.trim()}
            >
              {pending ? <Loader2 className="animate-spin" /> : null}
              Remove
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A monthly amount: change it from a month, or end it from one. The months
 * run from its first to next month, newest first. One that has ended is
 * only shown.
 */
function MonthlyDialog({ entry, onClose }: { entry: Monthly; onClose: () => void }) {
  const { pending, run } = useEntryAction(onClose);
  const thisMonth = monthOf(teamToday(new Date()));
  const months = monthsEndingWith(shiftMonth(thisMonth, 1), 24)
    .filter((m) => m >= entry.from)
    .reverse();
  const [fromMonth, setFromMonth] = useState(thisMonth > entry.from ? thisMonth : entry.from);
  const [newAmount, setNewAmount] = useState("");
  const monthlyCents = inputToCents(newAmount);
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!monthlyCents) return;
            run(
              () => changeCompanyRecurringAction({ id: entry.id, fromMonth, monthlyCents }),
              `${entry.label}: ${formatCents(monthlyCents)} a month from ${monthWords(fromMonth)}.`
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>{entry.label}</DialogTitle>
            <DialogDescription>
              {about(entry)} a month from {monthWords(entry.from)}
              {entry.until ? `, ended from ${monthWords(entry.until)}` : ""}
              {entry.addedBy ? `, added by ${entry.addedBy}` : ""}.
            </DialogDescription>
          </DialogHeader>
          {entry.until ? null : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <DollarField
                id="company-new-amount"
                label="New amount"
                value={newAmount}
                onChange={setNewAmount}
              />
              <Field label="From" htmlFor="company-from-month">
                <Select value={fromMonth} onValueChange={setFromMonth} disabled={pending}>
                  <SelectTrigger id="company-from-month">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {months.map((m) => (
                      <SelectItem key={m} value={m}>
                        {monthWords(m)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="glass" size="pill" onClick={onClose} disabled={pending}>
              {entry.until ? "Close" : "Cancel"}
            </Button>
            {entry.until ? null : (
              <>
                <Button type="submit" size="pill" disabled={pending || !monthlyCents}>
                  Change the amount
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="pill"
                  disabled={pending}
                  onClick={() =>
                    run(
                      () =>
                        changeCompanyRecurringAction({
                          id: entry.id,
                          fromMonth,
                          monthlyCents: null,
                        }),
                      `Ended ${entry.label} from ${monthWords(fromMonth)}.`
                    )
                  }
                >
                  End it
                </Button>
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
