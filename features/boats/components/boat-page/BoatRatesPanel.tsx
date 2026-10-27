"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil } from "lucide-react";
import { saveBoatBookingSettingsAction, saveBoatRatesAction } from "@/features/boats/boat-rates.actions";
import type { BoatRatesEditorVM } from "@/features/boats/boat-rates.types";
import { centsToDollarsInput, dollarsToCentsInput, rateLength } from "@/features/boats/boat-presentation";
import { fillNets, rateViews, ratesToSave, type RateView } from "@/features/boats/domain/rate-rows";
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
import { Input } from "@/shared/components/ui/input";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money";
import { EditRow, RowField, saveError } from "./EditRow";
import { RatesEditGrid } from "./RatesEditGrid";

const money = (cents: number) => formatCents(cents, { showZeroCents: false });
const chip = "inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset";

/** Whole percent 0–50 typed in the margin field, else null. */
function marginOf(text: string): number | null {
  const n = Number(text);
  return text.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 50 ? n : null;
}

/**
 * Rates and money (PORTALS 9.8): the margin on the owner's net, each rate's
 * net, guest price, margin and whether it's bookable, the cleaning fee, and
 * Fill nets for an owner's boat whose rates have none. Typing a new margin
 * shows the guest prices it would give before it's saved. Edit opens every
 * rate to change at once (RatesEditGrid).
 */
export function BoatRatesPanel({ editor, className }: { editor: BoatRatesEditorVM; className?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [margin, setMargin] = useState(String(editor.markupPercent));
  const [marginError, setMarginError] = useState<string | null>(null);
  const [savingMargin, startMargin] = useTransition();
  const [filling, setFilling] = useState(false);

  const trying = marginOf(margin);
  const marginChanged = trying !== null && trying !== editor.markupPercent;
  const shownMargin = trying ?? editor.markupPercent;
  const facts = { roundToCents: editor.priceRoundingCents, ownerIsHouse: editor.ownerIsHouse };
  const views = rateViews(editor.rates, { ...facts, markupPercent: shownMargin });
  const toFill = fillNets(editor.rates, { ...facts, markupPercent: editor.markupPercent });

  function saveMargin() {
    if (trying === null) return;
    startMargin(async () => {
      setMarginError(null);
      const result = await saveBoatBookingSettingsAction({ boatId: editor.boatId, patch: { markupPercent: trying } });
      if (result.success) {
        toast({ title: "Margin saved", description: "Guest prices that follow the net moved with it." });
        router.refresh();
      } else {
        setMarginError(saveError(result));
      }
    });
  }

  const marginField = (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Margin</span>
      <span className="relative">
        <Input
          inputMode="numeric"
          aria-label="Margin, percent of the owner's net"
          value={margin}
          onChange={(e) => setMargin(e.target.value)}
          disabled={editing}
          className={cn("h-9 w-20 rounded-full pr-7 text-right tabular-nums", trying === null && "border-destructive")}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted-foreground">%</span>
      </span>
      <span className="text-muted-foreground">on the owner&apos;s net</span>
      {marginChanged ? (
        <>
          <Button type="button" size="sm" className="h-8 rounded-full px-4" onClick={saveMargin} disabled={savingMargin}>
            {savingMargin ? <Loader2 className="size-4 animate-spin" /> : "Save margin"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 rounded-full"
            disabled={savingMargin}
            onClick={() => setMargin(String(editor.markupPercent))}
          >
            Cancel
          </Button>
        </>
      ) : null}
    </div>
  );

  return (
    <GlassPanel
      title="Rates and money"
      aside={
        editing ? null : (
          <Button type="button" variant="glass" size="sm" className="h-8 gap-1.5 rounded-full px-3.5" onClick={() => setEditing(true)}>
            <Pencil className="size-3.5" />
            Edit
          </Button>
        )
      }
      className={className}
    >
      {marginField}
      {marginError ? <p className="text-sm text-destructive">{marginError}</p> : null}

      {editing ? (
        <RatesEditGrid editor={editor} onDone={() => setEditing(false)} />
      ) : (
        <>
          {views.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">No rates yet: guests can&apos;t book it. Edit to add them.</p>
          ) : (
            <RatesTable views={views} ownerIsHouse={editor.ownerIsHouse} onAddNet={() => setEditing(true)} />
          )}
          <EditRow
            label="Cleaning fee"
            value={editor.cleaningFeeCents ? money(editor.cleaningFeeCents) : "None"}
            initial={centsToDollarsInput(editor.cleaningFeeCents)}
            onSave={(text) => {
              const cents = dollarsToCentsInput(text);
              if (cents !== null && Number.isNaN(cents)) {
                return Promise.resolve({ success: false, error: "The cleaning fee is a dollar amount." });
              }
              return saveBoatBookingSettingsAction({ boatId: editor.boatId, patch: { cleaningFeeCents: cents } });
            }}
            edit={(draft, set) => (
              <RowField label="Added to every trip, empty for none">
                <Input inputMode="decimal" value={draft} onChange={(e) => set(e.target.value)} className="h-10 rounded-xl tabular-nums" />
              </RowField>
            )}
          />
          {toFill.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-glass-inset px-4 py-3">
              <p className="text-sm text-muted-foreground">
                Each missing net becomes the guest price ÷ {(1 + editor.markupPercent / 100).toFixed(2)}, rounded down to{" "}
                {money(editor.priceRoundingCents)}.
              </p>
              <Button type="button" variant="glass" className="h-9 rounded-full px-4" onClick={() => setFilling(true)}>
                Fill nets from guest prices
              </Button>
            </div>
          ) : null}
        </>
      )}
      <FillNetsDialog editor={editor} open={filling} onOpenChange={setFilling} />
    </GlassPanel>
  );
}

function NetCell({ v, ownerIsHouse, onAddNet }: { v: RateView; ownerIsHouse: boolean; onAddNet: () => void }) {
  if (v.netCents !== null) return <>{money(v.netCents)}</>;
  if (ownerIsHouse) return <span className="text-muted-foreground">None</span>;
  return (
    <button type="button" onClick={onAddNet} className="font-semibold text-foreground underline underline-offset-4">
      Add net
    </button>
  );
}

function PriceCell({ v, ownerIsHouse }: { v: RateView; ownerIsHouse: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-x-2">
      {money(v.guestCents)}
      {v.setByHand && !ownerIsHouse ? <span className="text-xs font-normal text-muted-foreground">Set by hand</span> : null}
    </span>
  );
}

function MarginCell({ v }: { v: RateView }) {
  if (v.cantQuote) return <span className={cn(chip, "bg-warning-soft text-warning ring-warning/40")}>Can&apos;t be quoted</span>;
  return v.marginCents === null ? <span className="text-muted-foreground">—</span> : <>{money(v.marginCents)}</>;
}

/** A table from md up; one card per length on a phone. */
function RatesTable({ views, ownerIsHouse, onAddNet }: { views: RateView[]; ownerIsHouse: boolean; onAddNet: () => void }) {
  const length = (v: RateView) => v.label || rateLength(v.unit, v.quantity);
  return (
    <>
      <table className="hidden w-full text-sm md:table">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-medium">Length</th>
            <th className="px-3 py-2 text-right font-medium">Owner&apos;s net</th>
            <th className="px-3 py-2 text-right font-medium">Guest price</th>
            <th className="px-3 py-2 text-right font-medium">Margin</th>
            <th className="py-2 pl-3 text-right font-medium">Bookable</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {views.map((v) => (
            <tr key={v.id} className={cn("border-t border-glass-border", !v.bookable && "text-muted-foreground")}>
              <td className="h-12 py-2 pr-3 font-medium">{length(v)}</td>
              <td className="px-3 py-2 text-right font-semibold">
                <NetCell v={v} ownerIsHouse={ownerIsHouse} onAddNet={onAddNet} />
              </td>
              <td className="px-3 py-2 text-right font-semibold">
                <PriceCell v={v} ownerIsHouse={ownerIsHouse} />
              </td>
              <td className="px-3 py-2 text-right">
                <MarginCell v={v} />
              </td>
              <td className="py-2 pl-3 text-right">{v.bookable ? "Yes" : "No"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="flex flex-col gap-2 md:hidden">
        {views.map((v) => (
          <li key={v.id} className={cn("rounded-2xl bg-glass-inset px-4 py-3", !v.bookable && "opacity-70")}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground">{length(v)}</span>
              <span className="text-xs text-muted-foreground">{v.bookable ? "Bookable" : "Not bookable"}</span>
            </div>
            <dl className="mt-2 grid grid-cols-3 gap-2 text-sm tabular-nums">
              <div>
                <dt className="text-xs text-muted-foreground">Owner&apos;s net</dt>
                <dd className="font-semibold">
                  <NetCell v={v} ownerIsHouse={ownerIsHouse} onAddNet={onAddNet} />
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Guest price</dt>
                <dd className="font-semibold">{money(v.guestCents)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Margin</dt>
                <dd>
                  <MarginCell v={v} />
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Fill nets (PORTALS 9.8): every missing net at once, in one confirm, with what each becomes. */
function FillNetsDialog({
  editor,
  open,
  onOpenChange,
}: {
  editor: BoatRatesEditorVM;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const filled = fillNets(editor.rates, {
    markupPercent: editor.markupPercent,
    roundToCents: editor.priceRoundingCents,
    ownerIsHouse: editor.ownerIsHouse,
  });
  const byId = new Map(editor.rates.map((r) => [r.id, r]));

  function save() {
    start(async () => {
      setError(null);
      const nets = new Map(filled.map((f) => [f.id, f.netCents]));
      const result = await saveBoatRatesAction({ boatId: editor.boatId, rates: ratesToSave(editor.rates, nets) });
      if (result.success) {
        toast({ title: `${filled.length} net${filled.length === 1 ? "" : "s"} filled in` });
        onOpenChange(false);
        router.refresh();
      } else {
        setError(saveError(result));
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Fill nets from guest prices</DialogTitle>
          <DialogDescription>Guest prices stay as they are. Change any net later with Edit.</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col divide-y divide-glass-border text-sm tabular-nums">
          {filled.map((f) => {
            const r = byId.get(f.id);
            if (!r) return null;
            return (
              <li key={f.id} className="flex items-center justify-between gap-3 py-2">
                <span className="text-foreground">{r.label || rateLength(r.unit, r.quantity)}</span>
                <span className="text-muted-foreground">
                  {money(r.guestPriceCents)} guest price, net <b className="font-semibold text-foreground">{money(f.netCents)}</b>
                </span>
              </li>
            );
          })}
        </ul>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter>
          <Button variant="ghost" className="rounded-full" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button className="rounded-full px-5" onClick={save} disabled={pending || filled.length === 0}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : `Fill ${filled.length} net${filled.length === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
