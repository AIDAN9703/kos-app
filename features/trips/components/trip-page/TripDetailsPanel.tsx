"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeftRight, Check, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { DateTimePicker } from "@/shared/components/ui/date-time-picker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";
import { CHANNELS, type Channel } from "@/shared/domain/values";
import { formatInTimeZone } from "date-fns-tz";
import { updateTripDetailsAction } from "../../trip.actions";
import { CHANNEL_LABELS } from "../../trip-presentation";
import type { CrewOption, TripPageVM } from "../../trip-page.types";
import { BoatTimes } from "../shared/BoatTimes";
import { AddBoatDialog, DropBoatDialog, OwnerOkDialog, SwapBoatDialog } from "./BoatDialogs";
import { CaptainControl, CrewControl } from "./CrewControls";
import { Dash, Fact, FormSection } from "./fields";
import { activeBoats, pageRights } from "./trip-page-rules";
import { useTripEditMode } from "./TripEditMode";
import { useTripRunner } from "./TripRunner";

type Boat = TripPageVM["boats"][number];

/**
 * The trip: each boat, most important first (the boat, its captain and crew,
 * then when, guests and pickup, then the owner's OK), and the notes. Captain,
 * crew and the owner's OK are live controls; Edit trip turns the rest into
 * the form. Boats are added, changed and dropped here.
 */
export function TripDetailsPanel({
  trip,
  crew,
}: {
  trip: TripPageVM;
  crew: { captains: CrewOption[]; crew: CrewOption[] };
}) {
  const { editing } = useTripEditMode();
  const rights = pageRights(trip);
  const [adding, setAdding] = useState(false);
  const boats = activeBoats(trip);
  const dropped = trip.boats.filter((b) => b.removedAt !== null);

  return (
    <GlassPanel
      title={boats.length > 1 ? `Trip details · ${boats.length} boats` : "Trip details"}
      className="gap-4"
      aside={
        rights.editOpen && !editing ? (
          <Button
            variant="glass"
            size="sm"
            className="h-8 gap-1.5 border-0 px-3 text-xs"
            onClick={() => setAdding(true)}
          >
            <Plus className="size-3.5" />
            Add boat
          </Button>
        ) : null
      }
    >
      {editing && rights.editOpen ? (
        <DetailsForm trip={trip} />
      ) : (
        <div className="space-y-4">
          {boats.map((b) => (
            <BoatBlock
              key={b.tripBoatId}
              trip={trip}
              boat={b}
              crew={crew}
              many={boats.length > 1}
              editable={rights.editOpen}
            />
          ))}
          <Notes trip={trip} />
          {dropped.length > 0 ? (
            <div className="space-y-1 border-t border-glass-border pt-4 text-xs text-muted-foreground">
              {dropped.map((b) => (
                <p key={b.tripBoatId}>
                  <span className="font-medium text-foreground/80">{b.boatName}</span> was dropped
                  {b.removedReason ? `: ${b.removedReason}` : ""}
                </p>
              ))}
            </div>
          ) : null}
        </div>
      )}
      {adding ? <AddBoatDialog trip={trip} open={adding} onOpenChange={setAdding} /> : null}
    </GlassPanel>
  );
}

function BoatBlock({
  trip,
  boat,
  crew,
  many,
  editable,
}: {
  trip: TripPageVM;
  boat: Boat;
  crew: { captains: CrewOption[]; crew: CrewOption[] };
  many: boolean;
  editable: boolean;
}) {
  const [dialog, setDialog] = useState<"ok" | "swap" | "drop" | null>(null);
  const isAdmin = trip.viewer.basePath === "/admin/trips";
  const canDrop = activeBoats(trip).length > 1;

  return (
    <div className={many ? "space-y-4 rounded-2xl bg-glass-inset p-4" : "space-y-4"}>
      <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-3">
        <Fact label="Boat">
          <span className="flex items-center gap-2">
            {isAdmin ? (
              <Link
                href={`/admin/boats/${boat.boatId}`}
                className="truncate text-primary-strong hover:underline"
              >
                {boat.boatName}
              </Link>
            ) : (
              <span className="truncate">{boat.boatName}</span>
            )}
            {editable ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 shrink-0 rounded-full text-muted-foreground"
                    aria-label={`More for ${boat.boatName}`}
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="rounded-xl">
                  <DropdownMenuItem onSelect={() => setDialog("swap")}>
                    <ArrowLeftRight className="size-4" />
                    Change boat
                  </DropdownMenuItem>
                  {canDrop ? (
                    <DropdownMenuItem
                      onSelect={() => setDialog("drop")}
                      className="text-destructive focus:text-destructive"
                    >
                      <Trash2 className="size-4" />
                      Drop this boat
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </span>
          <span className="block text-xs font-normal text-muted-foreground">
            {boat.ownerIsHouse ? "KOS boat" : boat.ownerName}
          </span>
        </Fact>
        <Fact label="Captain">
          <CaptainControl
            tripId={trip.tripId}
            boat={boat}
            captains={crew.captains}
            editable={editable}
          />
        </Fact>
        <Fact label="Crew">
          <CrewControl tripId={trip.tripId} boat={boat} crew={crew.crew} editable={editable} />
        </Fact>
      </dl>

      <dl className="grid grid-cols-2 gap-x-8 gap-y-4 border-t border-glass-border pt-4 sm:grid-cols-4">
        <Fact label="When" className="col-span-2">
          <BoatTimes
            startsAt={boat.startsAt}
            endsAt={boat.endsAt}
            timezone={trip.timezone}
            showZone
            showYear
          />
        </Fact>
        <Fact label="Guests">
          <span className="tabular-nums">{boat.guestCount}</span>
        </Fact>
        <Fact label="Pickup">{boat.pickupLocation || <Dash />}</Fact>
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-glass-border pt-4">
        {boat.ownerConfirmedAt ? (
          <p className="flex min-w-0 items-start gap-2 text-sm">
            <Check className="mt-0.5 size-4 shrink-0 text-success" />
            <span className="min-w-0">
              <span className="font-medium">Owner&apos;s OK</span>
              <span className="text-muted-foreground">
                {" "}
                · {formatInTimeZone(boat.ownerConfirmedAt, trip.timezone, "MMM d, h:mm a")}
                {boat.ownerConfirmedBy ? ` by ${boat.ownerConfirmedBy}` : ""}
              </span>
              {boat.ownerConfirmationNote ? (
                <span className="block text-xs text-muted-foreground">
                  {boat.ownerConfirmationNote}
                </span>
              ) : null}
            </span>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Waiting for {boat.ownerIsHouse ? "the boat's OK" : `${boat.ownerName}'s OK`}
          </p>
        )}
        {editable ? (
          <Button
            variant="glass"
            size="sm"
            className="h-8 border-0 px-3 text-xs"
            onClick={() => setDialog("ok")}
          >
            {boat.ownerConfirmedAt ? "Update the OK" : "Record the owner's OK"}
          </Button>
        ) : null}
      </div>

      {boat.importClash ? (
        <p className="flex items-center gap-2 rounded-xl bg-warning-soft px-3 py-2 text-xs text-foreground">
          <AlertTriangle className="size-3.5 shrink-0 text-warning" />
          Clashes with an event on {boat.boatName}&apos;s own calendar. Check with the owner.
        </p>
      ) : null}

      {dialog === "ok" ? (
        <OwnerOkDialog tripId={trip.tripId} boat={boat} open onOpenChange={() => setDialog(null)} />
      ) : null}
      {dialog === "swap" ? (
        <SwapBoatDialog tripId={trip.tripId} boat={boat} open onOpenChange={() => setDialog(null)} />
      ) : null}
      {dialog === "drop" ? (
        <DropBoatDialog tripId={trip.tripId} boat={boat} open onOpenChange={() => setDialog(null)} />
      ) : null}
    </div>
  );
}

function Notes({ trip }: { trip: TripPageVM }) {
  if (!trip.occasion && !trip.guestNotes && !trip.staffNotes) return null;
  return (
    <dl className="grid gap-x-8 gap-y-4 border-t border-glass-border pt-4 sm:grid-cols-3">
      <Fact label="Occasion">{trip.occasion || <Dash />}</Fact>
      <Fact label="From the guest">
        <span className="whitespace-pre-wrap font-normal">{trip.guestNotes || <Dash />}</span>
      </Fact>
      <Fact label="Staff notes">
        <span className="whitespace-pre-wrap font-normal">{trip.staffNotes || <Dash />}</span>
      </Fact>
    </dl>
  );
}

type BoatDraft = { startsAt: string; endsAt: string; guests: string; pickup: string };

/** Edit trip: each boat's times, guests and pickup, and the trip's notes and channel. */
function DetailsForm({ trip }: { trip: TripPageVM }) {
  const run = useTripRunner();
  const { registerSaver, markResized } = useTripEditMode();
  const boats = activeBoats(trip);
  const [drafts, setDrafts] = useState<Record<string, BoatDraft>>(() =>
    Object.fromEntries(
      boats.map((b) => [
        b.tripBoatId,
        {
          startsAt: b.startsAt.toISOString(),
          endsAt: b.endsAt.toISOString(),
          guests: String(b.guestCount),
          pickup: b.pickupLocation ?? "",
        },
      ])
    )
  );
  const [occasion, setOccasion] = useState(trip.occasion ?? "");
  const [guestNotes, setGuestNotes] = useState(trip.guestNotes ?? "");
  const [staffNotes, setStaffNotes] = useState(trip.staffNotes ?? "");
  const [channel, setChannel] = useState<Channel>(trip.channel);

  const save = useRef<() => Promise<{ ok: boolean }>>(async () => ({ ok: true }));
  async function saveDetails(): Promise<{ ok: boolean }> {
    const changedBoats = boats.flatMap((b) => {
      const d = drafts[b.tripBoatId];
      const patch: {
        tripBoatId: string;
        startsAt?: string;
        endsAt?: string;
        guestCount?: number;
        pickupLocation?: string | null;
      } = { tripBoatId: b.tripBoatId };
      if (d.startsAt !== b.startsAt.toISOString()) patch.startsAt = d.startsAt;
      if (d.endsAt !== b.endsAt.toISOString()) patch.endsAt = d.endsAt;
      const guests = Number.parseInt(d.guests, 10);
      if (Number.isFinite(guests) && guests !== b.guestCount) patch.guestCount = guests;
      if (d.pickup.trim() !== (b.pickupLocation ?? "")) patch.pickupLocation = d.pickup;
      return Object.keys(patch).length > 1 ? [patch] : [];
    });
    const input: Record<string, unknown> = { tripId: trip.tripId };
    if (changedBoats.length > 0) input.boats = changedBoats;
    if (occasion.trim() !== (trip.occasion ?? "")) input.occasion = occasion;
    if (guestNotes.trim() !== (trip.guestNotes ?? "")) input.guestNotes = guestNotes;
    if (staffNotes.trim() !== (trip.staffNotes ?? "")) input.staffNotes = staffNotes;
    if (channel !== trip.channel) input.channel = channel;
    if (Object.keys(input).length === 1) return { ok: true };
    const r = await run((ack) => updateTripDetailsAction({ ...input, acknowledgeWarnings: ack }));
    return { ok: r.ok };
  }
  useEffect(() => {
    save.current = saveDetails;
  });
  useEffect(() => registerSaver("details", () => save.current()), [registerSaver]);

  const setDraft = (id: string, patch: Partial<BoatDraft>) => {
    setDrafts((all) => ({ ...all, [id]: { ...all[id], ...patch } }));
    if (patch.startsAt === undefined && patch.endsAt === undefined) return;
    // A new length changes what the rate charges: the price form reprices it on Done.
    const b = boats.find((x) => x.tripBoatId === id);
    const d = { ...drafts[id], ...patch };
    const length = Date.parse(d.endsAt) - Date.parse(d.startsAt);
    if (b) {
      markResized(
        id,
        Number.isFinite(length) && length !== b.endsAt.getTime() - b.startsAt.getTime()
      );
    }
  };

  return (
    <div className="space-y-6">
      {boats.map((b) => {
        const d = drafts[b.tripBoatId];
        return (
          <FormSection key={b.tripBoatId} title={b.boatName}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>
                  Start <span className="font-normal text-muted-foreground">boat&apos;s local time</span>
                </Label>
                <DateTimePicker
                  value={d.startsAt}
                  onChange={(v) => setDraft(b.tripBoatId, { startsAt: v })}
                  timeZone={trip.timezone}
                />
              </div>
              <div className="space-y-1.5">
                <Label>End</Label>
                <DateTimePicker
                  value={d.endsAt}
                  onChange={(v) => setDraft(b.tripBoatId, { endsAt: v })}
                  timeZone={trip.timezone}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Guests</Label>
                <Input
                  type="number"
                  min={1}
                  value={d.guests}
                  onChange={(e) => setDraft(b.tripBoatId, { guests: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Pickup</Label>
                <Input
                  value={d.pickup}
                  onChange={(e) => setDraft(b.tripBoatId, { pickup: e.target.value })}
                  placeholder="Marina or dock"
                />
              </div>
            </div>
          </FormSection>
        );
      })}
      <FormSection title="About the trip">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Occasion</Label>
            <Input
              value={occasion}
              onChange={(e) => setOccasion(e.target.value)}
              placeholder="Birthday, bachelorette, sunset cruise"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Came in by</Label>
            <Select value={channel} onValueChange={(v) => setChannel(v as Channel)}>
              <SelectTrigger className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CHANNELS.map((c) => (
                  <SelectItem key={c} value={c}>
                    {CHANNEL_LABELS[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>From the guest</Label>
          <Textarea
            value={guestNotes}
            onChange={(e) => setGuestNotes(e.target.value)}
            rows={2}
            className="resize-none"
            placeholder="What they asked for"
          />
        </div>
        <div className="space-y-1.5">
          <Label>Staff notes</Label>
          <Textarea
            value={staffNotes}
            onChange={(e) => setStaffNotes(e.target.value)}
            rows={2}
            className="resize-none"
            placeholder="Staff only"
          />
        </div>
      </FormSection>
    </div>
  );
}
