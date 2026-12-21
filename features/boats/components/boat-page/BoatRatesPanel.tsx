"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil } from "lucide-react";
import {
  saveBoatBookingSettingsAction,
  saveBoatRatesAction,
} from "@/features/boats/boat-rates.actions";
import type { BoatRatesEditorVM } from "@/features/boats/boat-rates.types";
import {
  centsToDollarsInput,
  dollarsToCentsInput,
  rateLength,
} from "@/features/boats/boat-presentation";
import { fillNets, rateViews, ratesToSave, type RateView } from "@/features/boats/domain/rate-rows";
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
import { Input } from "@/shared/components/ui/input";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money";
import { EditRow, RowField, saveError } from "@/shared/components/EditRow";
import { BoatChip } from "../BoatChips";
import { MoneyInput } from "@/shared/components/ui/money-input";
import { RatesEditGrid } from "./RatesEditGrid";

const money = (cents: number) => formatCents(cents, { showZeroCents: false });

/** Whole percent 0–50 typed in the margin field, else null. */
function marginOf(text: string): number | null {
  const n = Number(text);
  return text.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 50 ? n : null;
}

/**
 * Rates and money (PORTALS 9.8): the margin on the owner's net, each rate's
 * net, guest price, margin and whether it's bookable, the cleaning fee, and
 * Fill nets for an owner's boat whose rates have none. Typing a new margin
 * shows the guest prices it would give before it's saved. The pencil opens
 * every rate to change at once (RatesEditGrid). A KOS fleet boat has no
 * owner's net, so it shows only its guest prices: the margin, the nets and
 * the margins come back if one of its rates ever has a net. A viewer who
 * doesn't see KOS's economics (`editor.economics`) gets only the guest
 * prices too, and one who can't change the rates (`editor.canEditRates`)
 * gets no pencil, no Fill nets and a read-only cleaning fee.
 */
export function BoatRatesPanel({ editor }: { editor: BoatRatesEditorVM }) {
  const router = useRouter();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [margin, setMargin] = useState(String(editor.markupPercent ?? ""));
  const [marginError, setMarginError] = useState<string | null>(null);
  const [savingMargin, startMargin] = useTransition();
  const [filling, setFilling] = useState(false);
  const marginId = useId();

  const trying = marginOf(margin);
  const marginChanged = trying !== null && trying !== editor.markupPercent;
  // Without the economics there's no margin, and no net for a price to follow (rateViews).
  const savedMargin = editor.markupPercent ?? 0;
  const shownMargin = trying ?? savedMargin;
  const facts = { roundToCents: editor.priceRoundingCents, ownerIsHouse: editor.ownerIsHouse };
  const views = rateViews(editor.rates, { ...facts, markupPercent: shownMargin });
  const toFill = editor.canEditRates
    ? fillNets(editor.rates, { ...facts, markupPercent: savedMargin })
    : [];
  const nets =
    editor.economics && (!editor.ownerIsHouse || editor.rates.some((r) => r.hasOwnerNet));
  const canEdit = editor.canEditRates;

  function saveMargin() {
    if (trying === null) return;
    startMargin(async () => {
      setMarginError(null);
      const result = await saveBoatBookingSettingsAction({
        boatId: editor.boatId,
        patch: { markupPercent: trying },
      });
      if (result.success) {
        toast({
          title: "Margin saved",
          description: "Guest prices that follow the net moved with it.",
        });
        router.refresh();
      } else {
        setMarginError(saveError(result));
      }
    });
  }

  /** The pencil opens every rate; a typed margin waits (its Save hidden) until the grid closes. */
  function openRates() {
    setEditing(true);
  }

  const marginField = (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <label htmlFor={marginId} className="text-[13px] font-medium text-foreground/85">
        Margin
      </label>
      <span className="relative">
        <Input
          id={marginId}
          inputMode="numeric"
          aria-describedby={`${marginId}-on`}
          aria-invalid={trying === null}
          value={margin}
          onChange={(e) => setMargin(e.target.value)}
          disabled={editing || !canEdit}
          // Room for the % at the end.
          className="w-24 pr-8 text-right tabular-nums"
        />
        <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-muted-foreground">
          %
        </span>
      </span>
      <span id={`${marginId}-on`} className="text-muted-foreground">
        on the owner&apos;s net
      </span>
      {marginChanged && !editing && canEdit ? (
        <>
          <Button type="button" size="pill-sm" onClick={saveMargin} disabled={savingMargin}>
            {savingMargin ? <Loader2 className="animate-spin" /> : "Save margin"}
          </Button>
          <Button
            type="button"
            variant="glass"
            size="pill-sm"
            disabled={savingMargin}
            onClick={() => setMargin(String(savedMargin))}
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
        editing || !canEdit ? null : (
          <button
            type="button"
            aria-label="Edit the rates"
            onClick={openRates}
            className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground"
          >
            <Pencil className="size-3.5" />
          </button>
        )
      }
    >
      {nets ? marginField : null}
      {marginError ? <p className="text-sm text-destructive">{marginError}</p> : null}

      {editing ? (
        <RatesEditGrid editor={editor} onDone={() => setEditing(false)} />
      ) : (
        <>
          {views.length === 0 ? (
            <EmptyLine>
              No rates yet, so guests can&apos;t book it.
              {canEdit ? " Add them with the pencil." : null}
            </EmptyLine>
          ) : (
            <RatesTable
              views={views}
              ownerIsHouse={editor.ownerIsHouse}
              nets={nets}
              onAddNet={canEdit ? openRates : null}
            />
          )}
          <EditRow
            label="Cleaning fee"
            readOnly={!canEdit}
            value={editor.cleaningFeeCents ? money(editor.cleaningFeeCents) : "None"}
            initial={centsToDollarsInput(editor.cleaningFeeCents)}
            onSave={(text) => {
              const cents = dollarsToCentsInput(text);
              if (cents !== null && Number.isNaN(cents)) {
                return Promise.resolve({
                  success: false,
                  error: "The cleaning fee is a dollar amount.",
                });
              }
              return saveBoatBookingSettingsAction({
                boatId: editor.boatId,
                patch: { cleaningFeeCents: cents },
              });
            }}
            edit={(draft, set) => (
              <RowField label="Added to every trip, empty for none">
                <MoneyInput
                  aria-label="Cleaning fee"
                  value={draft}
                  onChange={(e) => set(e.target.value)}
                />
              </RowField>
            )}
          />
          {toFill.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-glass-border pt-3">
              <p className="min-w-0 flex-1 text-sm text-muted-foreground">
                Each missing net becomes the guest price ÷ {(1 + savedMargin / 100).toFixed(2)},
                rounded down to {money(editor.priceRoundingCents)}.
              </p>
              <Button type="button" variant="glass" size="pill-sm" onClick={() => setFilling(true)}>
                Fill nets from guest prices
              </Button>
            </div>
          ) : null}
        </>
      )}
      {canEdit ? <FillNetsDialog editor={editor} open={filling} onOpenChange={setFilling} /> : null}
    </GlassPanel>
  );
}

function NetCell({
  v,
  ownerIsHouse,
  onAddNet,
}: {
  v: RateView;
  ownerIsHouse: boolean;
  /** Null for a viewer who can't change the rates. */
  onAddNet: (() => void) | null;
}) {
  if (v.netCents !== null) return <>{money(v.netCents)}</>;
  if (ownerIsHouse || !onAddNet) return <span className="text-muted-foreground">None</span>;
  return (
    <button
      type="button"
      onClick={onAddNet}
      className="font-semibold text-foreground underline underline-offset-4"
    >
      Add net
    </button>
  );
}

function PriceCell({ v, ownerIsHouse }: { v: RateView; ownerIsHouse: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-x-2">
      {money(v.guestCents)}
      {v.setByHand && !ownerIsHouse ? (
        <span className="text-xs font-normal text-muted-foreground">Set by hand</span>
      ) : null}
    </span>
  );
}

function MarginCell({ v }: { v: RateView }) {
  if (v.cantQuote) {
    return <BoatChip tone="warning">Can&apos;t be quoted</BoatChip>;
  }
  return v.marginCents === null ? (
    <span className="text-muted-foreground">—</span>
  ) : (
    <>{money(v.marginCents)}</>
  );
}

/**
 * A table from md up; one card per length on a phone. Without `nets` (a KOS
 * fleet boat) the owner's net and margin columns are left out.
 */
function RatesTable({
  views,
  ownerIsHouse,
  nets,
  onAddNet,
}: {
  views: RateView[];
  ownerIsHouse: boolean;
  nets: boolean;
  onAddNet: (() => void) | null;
}) {
  const length = (v: RateView) => v.label || rateLength(v.unit, v.quantity);
  return (
    <>
      <table className="hidden w-full text-sm md:table">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-medium">Length</th>
            {nets ? <th className="px-3 py-2 text-right font-medium">Owner&apos;s net</th> : null}
            <th className="px-3 py-2 text-right font-medium">Guest price</th>
            {nets ? <th className="px-3 py-2 text-right font-medium">Margin</th> : null}
            <th className="py-2 pl-3 text-right font-medium">Bookable</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {views.map((v) => (
            <tr
              key={v.id}
              className={cn("border-t border-glass-border", !v.bookable && "text-muted-foreground")}
            >
              <td className="h-12 py-2 pr-3 font-medium">{length(v)}</td>
              {nets ? (
                <td className="px-3 py-2 text-right font-semibold">
                  <NetCell v={v} ownerIsHouse={ownerIsHouse} onAddNet={onAddNet} />
                </td>
              ) : null}
              <td className="px-3 py-2 text-right font-semibold">
                <PriceCell v={v} ownerIsHouse={ownerIsHouse} />
              </td>
              {nets ? (
                <td className="px-3 py-2 text-right">
                  <MarginCell v={v} />
                </td>
              ) : null}
              <td className="py-2 pl-3 text-right">{v.bookable ? "Yes" : "No"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="flex flex-col md:hidden">
        {views.map((v) =>
          nets ? (
            <li
              key={v.id}
              className={cn("border-t border-glass-border py-3", !v.bookable && "opacity-70")}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">{length(v)}</span>
                <span className="text-xs text-muted-foreground">
                  {v.bookable ? "Bookable" : "Not bookable"}
                </span>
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
                {/* The "Can't be quoted" chip is too wide for a third of a phone: its own row. */}
                <div className={cn(v.cantQuote && "col-span-3")}>
                  <dt className="text-xs text-muted-foreground">Margin</dt>
                  <dd>
                    <MarginCell v={v} />
                  </dd>
                </div>
              </dl>
            </li>
          ) : (
            // Only a price to show: one line, the length and what guests pay.
            <li
              key={v.id}
              className={cn(
                "flex min-h-12 items-center justify-between gap-3 border-t border-glass-border py-2 text-sm",
                !v.bookable && "text-muted-foreground"
              )}
            >
              <span className="font-medium">{length(v)}</span>
              <span className="text-right">
                <span className="font-semibold tabular-nums">{money(v.guestCents)}</span>
                {v.bookable ? null : <span className="block text-xs">Not bookable</span>}
              </span>
            </li>
          )
        )}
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
    markupPercent: editor.markupPercent ?? 0,
    roundToCents: editor.priceRoundingCents,
    ownerIsHouse: editor.ownerIsHouse,
  });
  const byId = new Map(editor.rates.map((r) => [r.id, r]));

  function save() {
    start(async () => {
      setError(null);
      const nets = new Map(filled.map((f) => [f.id, f.netCents]));
      const result = await saveBoatRatesAction({
        boatId: editor.boatId,
        rates: ratesToSave(editor.rates, nets),
      });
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
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Fill nets from guest prices</DialogTitle>
          <DialogDescription>
            Guest prices stay as they are. Change any net later with the pencil.
          </DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col divide-y divide-glass-border text-sm tabular-nums">
          {filled.map((f) => {
            const r = byId.get(f.id);
            if (!r) return null;
            return (
              <li key={f.id} className="flex items-center justify-between gap-3 py-2">
                <span className="text-foreground">{r.label || rateLength(r.unit, r.quantity)}</span>
                <span className="text-muted-foreground">
                  {money(r.guestPriceCents)} guest price, net{" "}
                  <b className="font-semibold text-foreground">{money(f.netCents)}</b>
                </span>
              </li>
            );
          })}
        </ul>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter className="gap-2">
          <Button
            variant="glass"
            size="pill"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button size="pill" onClick={save} disabled={pending || filled.length === 0}>
            {pending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              `Fill ${filled.length} net${filled.length === 1 ? "" : "s"}`
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
