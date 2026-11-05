"use client";

import type { ReactNode } from "react";
import { AlertTriangle, Loader2, RotateCw } from "lucide-react";
import { slotLengthLabel, type SlotLength } from "@/features/availability/domain/slot";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { formatBps, formatCents } from "@/shared/money/cents";
import { LOW_MARGIN_WORDS } from "@/shared/money/margin";
import type { RuleViolation } from "@/shared/lib/errors";
import { cn } from "@/shared/lib/utils/general-utils";
import type { PricePreview } from "../../trip-page.types";
import type { WhereItGoes } from "./composer-state";

/**
 * The composer's Price and money panel (PORTALS 9.4): the guest's lines and
 * total, the deposit, then for admins where it goes (owner pay, the captain
 * estimate, costs, KOS keeps with its share, and the commission of the
 * broker it goes to) with the amber line under 8%, the rule checks, and the
 * save area the composer passes in.
 */

function Line({
  label,
  value,
  strong,
  muted,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  strong?: boolean;
  muted?: boolean;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "flex items-baseline justify-between gap-3 py-1 text-sm",
        strong && "font-semibold",
        className
      )}
    >
      <span className={cn("min-w-0", muted && "text-muted-foreground")}>{label}</span>
      <span className="whitespace-nowrap tabular-nums">{value}</span>
    </p>
  );
}

function lineLabel(l: PricePreview["lines"][number], oneBoat: boolean, length: SlotLength): string {
  if (!oneBoat) return l.quantity > 1 ? `${l.label} × ${l.quantity}` : l.label;
  if (l.kind === "CHARTER") return `${l.label} · ${slotLengthLabel(length, "long")}`;
  if (l.kind === "CLEANING") return "Cleaning";
  return l.quantity > 1 ? `${l.label} × ${l.quantity}` : l.label;
}

export function ComposerMoney({
  preview,
  stale,
  failed,
  onRetry,
  length,
  hard,
  soft,
  unpriced,
  where,
  broker,
  children,
  className,
}: {
  preview: PricePreview | null;
  stale: boolean;
  failed: string | null;
  onRetry: () => void;
  length: SlotLength;
  hard: RuleViolation[];
  soft: RuleViolation[];
  unpriced: boolean;
  /** For admins; null for everyone else. */
  where: WhereItGoes | null;
  /** The broker it goes to, with their rate: their client's trip (admins). */
  broker: { name: string; rateBps: number | null } | null;
  /** The save area. */
  children: ReactNode;
  className?: string;
}) {
  const oneBoat = (preview?.boats.length ?? 0) <= 1;
  const guestLines = (preview?.lines ?? []).filter(
    (l) => l.kind !== "SERVICE_FEE" && l.kind !== "TAX"
  );
  const econ = where?.economics ?? null;
  return (
    <GlassPanel
      title={
        <span className="flex items-center gap-2">
          Price and money
          {stale ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : null}
        </span>
      }
      className={className}
    >
      {failed !== null ? (
        <div className="flex items-center gap-2 rounded-2xl bg-destructive-soft px-3.5 py-2.5 text-sm">
          <AlertTriangle className="size-4 shrink-0 text-destructive" />
          <span className="flex-1">Couldn&apos;t work out the price.</span>
          <Button type="button" variant="glass" size="pill-sm" onClick={onRetry}>
            <RotateCw />
            Retry
          </Button>
        </div>
      ) : null}

      {preview === null ? (
        failed === null ? (
          <EmptyLine>Pick a boat to see the price.</EmptyLine>
        ) : null
      ) : (
        <>
          <div>
            {guestLines.map((l, i) => (
              <Line
                key={`${l.kind}-${i}`}
                label={lineLabel(l, oneBoat, length)}
                value={formatCents(l.amountCents)}
                className={l.kind === "DISCOUNT" ? "text-success" : undefined}
              />
            ))}
            {preview.feeCents > 0 ? (
              <Line
                label={`Service fee ${formatBps(preview.serviceFeeBps)}`}
                value={formatCents(preview.feeCents)}
              />
            ) : null}
            <Line
              label="Total"
              value={formatCents(preview.totalCents)}
              strong
              className="mt-1 border-t border-glass-border pt-3 text-xl"
            />
            {/* What books it, as one more row: no box inside the panel. */}
            {preview.totalCents > 0 ? (
              <Line
                label={preview.depositBps >= 10_000 ? "Paid in full to book" : "Deposit to book"}
                value={formatCents(
                  preview.depositBps >= 10_000 ? preview.totalCents : preview.depositCents
                )}
                muted
                className="text-[13px] text-muted-foreground"
              />
            ) : null}
          </div>

          {where ? (
            <div>
              <div className="mb-1 flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-semibold">Where it goes</h3>
                <span className="text-xs text-muted-foreground">Admins only</span>
              </div>
              {/* KOS's own boat pays no owner: its $0 line says nothing, so it's left out. An
                  owner's boat keeps its line at $0, so a typed 0 shows before the quote goes. */}
              {where.owners
                .filter((_, i) => !preview.boats[i]?.ownerIsHouse)
                .map((o) => (
                  <Line
                    key={o.key}
                    label={
                      <>
                        {o.label}
                        {o.detail ? (
                          <span className="text-muted-foreground"> · {o.detail}</span>
                        ) : null}
                      </>
                    }
                    value={
                      o.amountCents === null ? (
                        <span className="text-muted-foreground">No net yet</span>
                      ) : (
                        formatCents(o.amountCents)
                      )
                    }
                  />
                ))}
              {where.captain ? (
                <Line
                  label={
                    <>
                      {where.captain.label}
                      {where.captain.detail ? (
                        <span className="text-muted-foreground"> · {where.captain.detail}</span>
                      ) : null}
                    </>
                  }
                  value={formatCents(where.captain.amountCents ?? 0)}
                />
              ) : null}
              {where.costs
                .filter((c) => (c.amountCents ?? 0) !== 0)
                .map((c) => (
                  <Line key={c.key} label={c.label} value={formatCents(c.amountCents ?? 0)} />
                ))}
              {econ ? (
                <>
                  <Line
                    label="KOS keeps"
                    value={
                      <>
                        {formatCents(econ.kosKeepsCents)}
                        {econ.keepsPercent ? (
                          <span className="ml-1 font-medium text-muted-foreground">
                            ({econ.keepsPercent})
                          </span>
                        ) : null}
                      </>
                    }
                    strong
                    className={cn(
                      "mt-1 border-t border-glass-border pt-3 text-base",
                      econ.lowMargin && "text-warning"
                    )}
                  />
                  {broker ? (
                    <Line
                      label={
                        <>
                          Broker commission · {broker.name}
                          <span className="text-muted-foreground">
                            {" "}
                            · {broker.rateBps === null ? "no rate set" : formatBps(broker.rateBps)}
                          </span>
                        </>
                      }
                      value={formatCents(econ.commissionCents)}
                    />
                  ) : null}
                </>
              ) : (
                <p className="pt-2 text-xs text-muted-foreground">
                  Set owner pay to see what KOS keeps.
                </p>
              )}
              {econ?.lowMargin ? (
                <p className="mt-3 flex items-center gap-2.5 rounded-2xl bg-warning-soft px-3.5 py-2.5 text-[13px] font-semibold text-warning ring-1 ring-inset ring-warning/40">
                  <AlertTriangle className="size-4 shrink-0" aria-hidden />
                  {LOW_MARGIN_WORDS}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      {hard.length > 0 || soft.length > 0 ? (
        <ul className="space-y-1.5 text-xs">
          {hard.map((w) => (
            <li
              key={`h-${w.code}-${w.message}`}
              className="flex gap-2 rounded-xl bg-destructive-soft px-3 py-2 text-foreground"
            >
              <AlertTriangle className="mt-px size-3.5 shrink-0 text-destructive" />
              {w.message}
            </li>
          ))}
          {soft.map((w) => (
            <li
              key={`s-${w.code}-${w.message}`}
              className="flex gap-2 rounded-xl bg-warning-soft px-3 py-2 text-foreground"
            >
              <AlertTriangle className="mt-px size-3.5 shrink-0 text-warning" />
              {w.message}
            </li>
          ))}
        </ul>
      ) : null}
      {unpriced ? (
        <p className="text-xs text-muted-foreground">
          No price yet: save it and price it from the trip page.
        </p>
      ) : null}

      <div className="h-px bg-glass-border" aria-hidden />
      {children}
    </GlassPanel>
  );
}
