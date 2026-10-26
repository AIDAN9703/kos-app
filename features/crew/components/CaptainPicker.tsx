"use client";

import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { cn } from "@/shared/lib/utils/general-utils";
import { adminInitials } from "@/shared/lib/utils/people-display";
import { captainChoicesAction } from "../crew.actions";
import type { CaptainChoice, CaptainChoicesVM, CaptainFit } from "../crew.types";
import { matchesCaptain } from "../domain/captain-fit";

/**
 * Pick the captain for one trip boat (PORTALS 6.1 i): free, licensed
 * captains first; one on another trip at that time, or without a license
 * through it, greyed with the reason. Search by name or email. The list is
 * read each time it opens, so it's current; assigning checks it all again.
 * Picking a row assigns them: `onPick` runs the caller's action and says
 * whether it went through (the caller closes the picker). If it didn't, the
 * list is read again.
 */
export function CaptainPicker({
  open,
  onOpenChange,
  tripBoatId,
  boatName,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripBoatId: string;
  boatName: string;
  onPick: (captainUserId: string) => Promise<boolean>;
}) {
  const [picking, setPicking] = useState<string | null>(null);

  return (
    <Dialog open={open} onOpenChange={(o) => picking === null && onOpenChange(o)}>
      <DialogContent className="flex max-h-[85dvh] flex-col gap-4 rounded-2xl sm:max-w-md">
        <PickerBody
          tripBoatId={tripBoatId}
          boatName={boatName}
          picking={picking}
          onPick={async (id) => {
            setPicking(id);
            const ok = await onPick(id);
            setPicking(null);
            return ok;
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

type Load =
  | { status: "loading" }
  | { status: "ready"; vm: CaptainChoicesVM }
  | { status: "error"; error: string };

const guests = (n: number) => (n === 1 ? "1 guest" : `${n} guests`);

/** The dialog's inside: mounted while it's open, so each opening reads the list afresh. */
function PickerBody({
  tripBoatId,
  boatName,
  picking,
  onPick,
}: {
  tripBoatId: string;
  boatName: string;
  picking: string | null;
  onPick: (captainUserId: string) => Promise<boolean>;
}) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState("");

  useEffect(() => {
    let live = true;
    void captainChoicesAction(tripBoatId).then((r) => {
      if (!live) return;
      setLoad(
        r.success && r.data
          ? { status: "ready", vm: r.data }
          : { status: "error", error: r.error ?? "Couldn't load the captains." }
      );
    });
    return () => {
      live = false;
    };
  }, [tripBoatId, attempt]);

  const reload = () => {
    setLoad({ status: "loading" });
    setAttempt((n) => n + 1);
  };

  const vm = load.status === "ready" ? load.vm : null;
  const shown = vm ? vm.choices.filter((c) => matchesCaptain(c, text)) : [];

  return (
    <>
      <DialogHeader>
        <DialogTitle>Captain for {boatName}</DialogTitle>
        <DialogDescription>
          {vm ? `${vm.when} · ${guests(vm.guestCount)}` : "Checking who's free"}
        </DialogDescription>
      </DialogHeader>

      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search captains"
          aria-label="Search captains"
          className="h-10 w-full rounded-full border border-glass-border bg-glass-inset pl-10 pr-4 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:bg-glass-strong focus:ring-1 focus:ring-glass-border"
        />
      </div>

      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-1 pb-1">
        {load.status === "loading"
          ? [0, 1, 2, 3].map((i) => (
              <div
                key={i}
                aria-hidden
                className="h-14 shrink-0 animate-pulse rounded-xl bg-glass-inset"
              />
            ))
          : null}
        {load.status === "error" ? (
          <div className="flex flex-col items-start gap-3 py-2">
            <p className="text-sm text-muted-foreground">{load.error}</p>
            <Button type="button" variant="glass" className="border-0" onClick={reload}>
              Try again
            </Button>
          </div>
        ) : null}
        {vm
          ? shown.map((c) => (
              <CaptainRow
                key={c.userId}
                choice={c}
                picking={picking}
                onPick={() =>
                  void onPick(c.userId).then((ok) => {
                    if (!ok) reload();
                  })
                }
              />
            ))
          : null}
        {vm && shown.length === 0 ? (
          <p className="py-2 text-sm text-muted-foreground">
            {vm.choices.length === 0
              ? "No other active captains. Make someone a captain from their person page."
              : "No captain by that name."}
          </p>
        ) : null}
      </div>
    </>
  );
}

const CHIP =
  "shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset";

function FitChip({ fit }: { fit: CaptainFit }) {
  if (fit.status === "free") {
    return <span className={cn(CHIP, "bg-success-soft text-success ring-success/25")}>Free</span>;
  }
  if (fit.status === "busy") {
    return <span className={cn(CHIP, "bg-warning-soft text-warning ring-warning/25")}>Busy</span>;
  }
  return (
    <span className={cn(CHIP, "bg-destructive-soft text-destructive ring-destructive/25")}>
      License
    </span>
  );
}

/** Why they can't be picked, or what to know about a free one. */
function FitDetail({ fit }: { fit: CaptainFit }) {
  if (fit.status !== "free") {
    return <span className="block text-xs text-muted-foreground">{fit.reason}</span>;
  }
  if (!fit.warning && !fit.note) return null;
  return (
    <span className="block text-xs text-muted-foreground">
      {fit.warning ? <span className="text-warning">{fit.warning}</span> : null}
      {fit.warning && fit.note ? " · " : null}
      {fit.note}
    </span>
  );
}

function CaptainRow({
  choice,
  picking,
  onPick,
}: {
  choice: CaptainChoice;
  picking: string | null;
  onPick: () => void;
}) {
  const pickable = choice.fit.status === "free";
  return (
    <button
      type="button"
      disabled={!pickable || picking !== null}
      onClick={onPick}
      className={cn(
        "flex w-full min-w-0 shrink-0 items-center gap-3 rounded-xl bg-glass-inset px-3 py-2.5 text-left transition-colors",
        pickable ? "hover:bg-foreground/10" : "cursor-not-allowed opacity-60",
        picking !== null && picking !== choice.userId && pickable && "opacity-60"
      )}
    >
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-[11px] font-semibold text-foreground"
      >
        {adminInitials(choice.name) || "?"}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{choice.name}</span>
        <FitDetail fit={choice.fit} />
      </span>
      {picking === choice.userId ? (
        <Loader2
          aria-label="Assigning"
          className="size-4 shrink-0 animate-spin text-muted-foreground"
        />
      ) : (
        <FitChip fit={choice.fit} />
      )}
    </button>
  );
}
