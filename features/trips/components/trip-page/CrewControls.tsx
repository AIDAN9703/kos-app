"use client";

import { useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { CaptainPicker } from "@/features/crew/components/CaptainPicker";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { adminInitials } from "@/shared/lib/utils/people-display";
import { assignCaptainAction, setCrewAction } from "../../trip.actions";
import type { CrewOption, TripPageVM } from "../../trip-page.types";
import { useTripRunner } from "./TripRunner";

type Boat = TripPageVM["boats"][number];

/** A person on the boat: initials, name, and an X to take them off. */
function PersonChip({
  name,
  onRemove,
  busy,
}: {
  name: string;
  onRemove?: () => void;
  busy: boolean;
}) {
  return (
    <span className="inline-flex h-9 max-w-full items-center gap-2 rounded-full bg-glass-inset px-1">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-xs font-semibold text-foreground">
        {adminInitials(name) || "?"}
      </span>
      <span className="min-w-0 truncate text-sm font-medium" title={name}>
        {name}
      </span>
      {onRemove ? (
        // The rows' small round icon button (EditRow's pencil), a size down to sit in the chip.
        <button
          type="button"
          disabled={busy}
          aria-label={`Take ${name} off`}
          onClick={onRemove}
          className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground disabled:opacity-60"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      ) : (
        <span className="w-2" />
      )}
    </span>
  );
}

function AddPill({
  label,
  short,
  busy,
  onClick,
}: {
  label: string;
  /** A phone's narrower words, so the pill stays inside the row's value column. */
  short?: string;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <Button type="button" variant="glass" size="pill-sm" disabled={busy} onClick={onClick}>
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />}
      {short ? (
        <>
          <span className="sm:hidden">{short}</span>
          <span className="max-sm:hidden">{label}</span>
        </>
      ) : (
        label
      )}
    </Button>
  );
}

/** A list of people to pick from, in a dialog. */
function PickPerson({
  open,
  onOpenChange,
  title,
  description,
  options,
  empty,
  busy,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  options: CrewOption[];
  empty: string;
  busy: boolean;
  onPick: (userId: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 flex max-h-72 flex-col gap-1.5 overflow-y-auto px-1">
          {options.map((o) => (
            <button
              key={o.userId}
              type="button"
              disabled={busy}
              onClick={() => onPick(o.userId)}
              className="flex w-full min-w-0 flex-col gap-0.5 rounded-xl bg-glass-inset px-3.5 py-2.5 text-left transition-colors hover:bg-glass-hover disabled:opacity-60"
            >
              <span className="truncate text-sm font-medium">{o.name}</span>
              <span className="truncate text-xs text-muted-foreground">{o.email}</span>
            </button>
          ))}
          {options.length === 0 ? <EmptyLine>{empty}</EmptyLine> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The boat's captain (rule 12.2): pick from who's free (CaptainPicker), or
 * take them off. A captain on another trip at the same time, or without a
 * license through the trip, is greyed there and refused by the server; one
 * over their passenger limit is a warning. The captain is sent the trip
 * sheet (assignCaptain).
 */
export function CaptainControl({
  tripId,
  boat,
  editable,
}: {
  tripId: string;
  boat: Boat;
  editable: boolean;
}) {
  const run = useTripRunner();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function assign(captainUserId: string | null): Promise<boolean> {
    setBusy(true);
    const r = await run((ack) =>
      assignCaptainAction(tripId, {
        tripBoatId: boat.tripBoatId,
        captainUserId,
        acknowledgeWarnings: ack,
      })
    );
    setBusy(false);
    if (r.ok) setOpen(false);
    return r.ok;
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {boat.captain ? (
        <PersonChip
          name={boat.captain.name}
          busy={busy}
          onRemove={editable ? () => void assign(null) : undefined}
        />
      ) : editable ? null : (
        <span className="text-sm text-muted-foreground">None yet</span>
      )}
      {editable ? (
        <AddPill
          label={boat.captain ? "Change" : "Assign captain"}
          short={boat.captain ? undefined : "Assign"}
          busy={busy}
          onClick={() => setOpen(true)}
        />
      ) : null}
      {editable ? (
        <CaptainPicker
          open={open}
          onOpenChange={setOpen}
          tripBoatId={boat.tripBoatId}
          boatName={boat.boatName}
          onPick={assign}
        />
      ) : null}
    </div>
  );
}

/**
 * The boat's crew: add or take off people. The picker offers only active
 * logins with the crew role that aren't deactivated (getCrewOptions), the
 * people setCrew takes (crew-rules); anyone already on can come off.
 */
export function CrewControl({
  tripId,
  boat,
  crew,
  editable,
}: {
  tripId: string;
  boat: Boat;
  crew: CrewOption[];
  editable: boolean;
}) {
  const run = useTripRunner();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const onBoat = new Set(boat.crew.map((c) => c.userId));

  async function save(next: { userId: string; role: string | null }[]) {
    setBusy(true);
    const r = await run(() => setCrewAction(tripId, { tripBoatId: boat.tripBoatId, crew: next }));
    setBusy(false);
    if (r.ok) setOpen(false);
  }
  const current = boat.crew.map((c) => ({ userId: c.userId, role: c.role }));

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {boat.crew.map((m) => (
        <PersonChip
          key={m.userId}
          name={m.role ? `${m.name} · ${m.role}` : m.name}
          busy={busy}
          onRemove={
            editable ? () => void save(current.filter((c) => c.userId !== m.userId)) : undefined
          }
        />
      ))}
      {boat.crew.length === 0 && !editable ? (
        <span className="text-sm text-muted-foreground">None</span>
      ) : null}
      {editable ? (
        <AddPill
          label={boat.crew.length === 0 ? "Add crew" : "Add"}
          busy={busy}
          onClick={() => setOpen(true)}
        />
      ) : null}
      <PickPerson
        open={open}
        onOpenChange={setOpen}
        title={`Crew for ${boat.boatName}`}
        description="People with the crew role. What they cost goes in the trip's costs."
        options={crew.filter((c) => !onBoat.has(c.userId))}
        empty="No one else to add. Make someone crew from their page in People."
        busy={busy}
        onPick={(id) => void save([...current, { userId: id, role: null }])}
      />
    </div>
  );
}
