"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, Loader2, Plus, Search } from "lucide-react";
import { OWNER_APPROVAL_CHOICES } from "@/features/boats/domain/owner-approval";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import type { OwnerApproval } from "@/shared/domain/values";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { Field } from "@/shared/components/ui/field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { moveBoatsToOwnerAction } from "../../owner-accounts.actions";
import type { MovableBoat, OwnerAccountBoat, OwnerAccountOption } from "../../owner-accounts.types";
import { OwnerAccountPicker } from "../OwnerAccountPicker";

const FALLBACK = "/images/boats/aerial6.jpg";

type MoveMode = "sale" | "correction";

/**
 * Ask before each booking, or Pre-approved (PORTALS 7.1): required, with no
 * default, unless the boats move to KOS fleet, which never asks.
 */
function ApprovalChoice({
  toHouse,
  value,
  onChange,
}: {
  toHouse: boolean;
  value: OwnerApproval | null;
  onChange: (v: OwnerApproval) => void;
}) {
  if (toHouse) {
    return <p className="text-sm text-muted-foreground">KOS fleet boats never ask an owner.</p>;
  }
  return (
    <Field label="Owner approval">
      <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
        <SegmentedPills
          label="Owner approval"
          options={OWNER_APPROVAL_CHOICES}
          value={value}
          onChange={(v) => v && onChange(v)}
        />
      </div>
    </Field>
  );
}

/** Sold, or filed under the wrong owner (rule 11.8): which trips go with the boat. */
function MoveModeChoice({
  value,
  onChange,
}: {
  value: MoveMode;
  onChange: (mode: MoveMode) => void;
}) {
  const options: { mode: MoveMode; title: string; detail: string }[] = [
    {
      mode: "correction",
      title: "It was filed under the wrong owner",
      detail: "Every trip moves, past ones too. Right for boats KOS fleet was only holding.",
    },
    {
      mode: "sale",
      title: "The boat changed hands",
      detail: "Upcoming trips move to the new owner. Past trips stay with the old one.",
    },
  ];
  return (
    <Field
      label="Why it's moving"
      hint="Money the old owner still holds for trips that move is pulled back, so the new owner is paid instead."
    >
      <div role="radiogroup" aria-label="Why it's moving" className="grid gap-2">
        {options.map((o) => (
          <button
            key={o.mode}
            type="button"
            role="radio"
            aria-checked={value === o.mode}
            onClick={() => onChange(o.mode)}
            className={cn(
              "rounded-2xl px-4 py-3 text-left ring-1 transition-colors ring-inset",
              value === o.mode
                ? "bg-foreground/10 ring-foreground/30"
                : "bg-glass-inset ring-glass-border hover:bg-foreground/5"
            )}
          >
            <span className="block text-sm font-medium text-foreground">{o.title}</span>
            <span className="block text-xs text-muted-foreground">{o.detail}</span>
          </button>
        ))}
      </div>
    </Field>
  );
}

function statusLabel(b: OwnerAccountBoat): string {
  if (b.managedBy === "OWNER" && b.listingStatus !== "APPROVED") {
    return {
      DRAFT: "Draft",
      IN_REVIEW: "Waiting to go live",
      CHANGES_REQUESTED: "Changes requested",
    }[b.listingStatus];
  }
  return b.active ? "Live" : "Hidden";
}

/**
 * The owner's boats, with "Move boats here" (from any other owner) and
 * "Move to…" per boat. Each move says whether the boat was filed under the
 * wrong owner (every trip moves; the default for boats coming here) or
 * changed hands (only upcoming trips move; the default for a boat leaving).
 */
export function OwnerBoatsPanel({
  accountId,
  isHouse,
  boats,
  movable,
  owners,
}: {
  accountId: string;
  isHouse: boolean;
  boats: OwnerAccountBoat[];
  movable: MovableBoat[];
  owners: OwnerAccountOption[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const houseId = owners.find((o) => o.isHouse)?.id;

  // "Move boats here"
  const [pickOpen, setPickOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [modeIn, setModeIn] = useState<MoveMode>("correction");
  const [approvalIn, setApprovalIn] = useState<OwnerApproval | null>(null);
  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return movable
      .filter((b) => b.ownerAccountId !== accountId)
      .filter(
        (b) => !q || b.name.toLowerCase().includes(q) || b.ownerName.toLowerCase().includes(q)
      );
  }, [movable, accountId, query]);

  // "Move to…" one boat
  const [moving, setMoving] = useState<OwnerAccountBoat | null>(null);
  const [target, setTarget] = useState("");
  const [modeOut, setModeOut] = useState<MoveMode>("sale");
  const [approvalOut, setApprovalOut] = useState<OwnerApproval | null>(null);
  const targetIsHouse = owners.find((o) => o.id === target)?.isHouse ?? false;

  function move(
    toAccountId: string,
    boatIds: string[],
    mode: MoveMode,
    ownerApproval: OwnerApproval | null,
    done: () => void
  ) {
    startTransition(async () => {
      const result = await moveBoatsToOwnerAction(toAccountId, {
        boatIds,
        mode,
        ownerApproval: ownerApproval ?? undefined,
      });
      if (!result.success) {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: result.message ?? "Moved" });
      done();
      router.refresh();
    });
  }

  return (
    <GlassPanel
      title={`Boats (${boats.length})`}
      aside={
        isHouse ? null : (
          <Button
            variant="glass"
            className="h-9 gap-1.5 border-0 px-4"
            onClick={() => {
              setPicked(new Set());
              setQuery("");
              setModeIn("correction");
              setApprovalIn(null);
              setPickOpen(true);
            }}
          >
            <Plus className="size-4" />
            Move boats here
          </Button>
        )
      }
    >
      {boats.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No boats yet. Move their boats here from KOS fleet.
        </p>
      ) : (
        <ul className="-mx-5 -mb-5 divide-y divide-glass-border border-t border-glass-border">
          {boats.map((b) => (
            <li key={b.id} className="flex items-center gap-3 px-5 py-2.5">
              <span className="relative size-10 shrink-0 overflow-hidden rounded-lg">
                <Image
                  src={b.mainImage || FALLBACK}
                  alt=""
                  fill
                  sizes="40px"
                  className="object-cover"
                />
              </span>
              <Link
                href={`/admin/boats/${b.id}`}
                className="min-w-0 flex-1 truncate text-sm font-medium text-foreground hover:underline"
              >
                {b.name}
              </Link>
              <span className="hidden text-xs text-muted-foreground sm:inline">
                {statusLabel(b)}
              </span>
              <Button
                variant="glass"
                className="h-8 gap-1.5 border-0 px-3 text-xs"
                onClick={() => {
                  setMoving(b);
                  setTarget("");
                  setModeOut("sale");
                  setApprovalOut(null);
                }}
              >
                <ArrowRightLeft className="size-3.5" />
                Move to…
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={pickOpen} onOpenChange={setPickOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Move boats here</DialogTitle>
            <DialogDescription>Pick the boats that belong to this owner.</DialogDescription>
          </DialogHeader>
          <label className="flex h-10 items-center gap-2 rounded-full bg-glass-inset px-4 ring-1 ring-glass-border ring-inset transition-colors focus-within:bg-glass-strong">
            <Search aria-hidden className="size-4 text-muted-foreground" />
            <input
              id="move-boats-search"
              aria-label="Search boats or owners"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search boats or owners…"
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </label>
          <ul className="max-h-80 divide-y divide-glass-border overflow-y-auto rounded-xl ring-1 ring-glass-border">
            {candidates.slice(0, 200).map((b) => (
              <li key={b.id}>
                <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-glass-inset">
                  <Checkbox
                    checked={picked.has(b.id)}
                    onCheckedChange={(checked) => {
                      const next = new Set(picked);
                      if (checked === true) next.add(b.id);
                      else next.delete(b.id);
                      setPicked(next);
                    }}
                  />
                  <span className="min-w-0 flex-1 truncate text-sm text-foreground">{b.name}</span>
                  <span
                    className={cn(
                      "truncate text-xs",
                      b.ownerAccountId === houseId ? "text-muted-foreground" : "text-warning"
                    )}
                  >
                    {b.ownerName}
                  </span>
                </label>
              </li>
            ))}
            {candidates.length === 0 ? (
              <li className="px-4 py-6 text-center text-sm text-muted-foreground">
                No boat matches.
              </li>
            ) : null}
          </ul>
          <MoveModeChoice value={modeIn} onChange={setModeIn} />
          <ApprovalChoice toHouse={isHouse} value={approvalIn} onChange={setApprovalIn} />
          <DialogFooter>
            <Button
              variant="glass"
              size="pill"
              onClick={() => setPickOpen(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button
              size="pill"
              disabled={pending || picked.size === 0 || (!isHouse && approvalIn === null)}
              onClick={() =>
                move(accountId, [...picked], modeIn, approvalIn, () => setPickOpen(false))
              }
            >
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              {picked.size === 0
                ? "Move boats"
                : `Move ${picked.size} ${picked.size === 1 ? "boat" : "boats"}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={moving !== null} onOpenChange={(o) => !o && setMoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move {moving?.name} to…</DialogTitle>
            <DialogDescription>
              The boat belongs to the owner you pick from now on.
            </DialogDescription>
          </DialogHeader>
          <Field label="New owner">
            <OwnerAccountPicker
              owners={owners.filter((o) => o.id !== accountId)}
              value={target}
              onChange={setTarget}
            />
          </Field>
          <MoveModeChoice value={modeOut} onChange={setModeOut} />
          {target ? (
            <ApprovalChoice toHouse={targetIsHouse} value={approvalOut} onChange={setApprovalOut} />
          ) : null}
          <DialogFooter>
            <Button variant="glass" size="pill" onClick={() => setMoving(null)} disabled={pending}>
              Cancel
            </Button>
            <Button
              size="pill"
              disabled={pending || !target || !moving || (!targetIsHouse && approvalOut === null)}
              onClick={() =>
                moving && move(target, [moving.id], modeOut, approvalOut, () => setMoving(null))
              }
            >
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              Move boat
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </GlassPanel>
  );
}
