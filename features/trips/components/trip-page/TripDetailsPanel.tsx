"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import { AlertTriangle, ArrowLeftRight, MoreHorizontal, Plus, Trash2 } from "lucide-react";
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
import { cn } from "@/shared/lib/utils/general-utils";
import { lengthWords } from "../../domain/money-card-facts";
import { updateTripDetailsAction } from "../../trip.actions";
import { CHANNEL_LABELS } from "../../trip-presentation";
import type { CrewOption, TripPageVM } from "../../trip-page.types";
import { AddBoatDialog, DropBoatDialog, SwapBoatDialog } from "./BoatDialogs";
import { CaptainControl, CrewControl } from "./CrewControls";
import { FormSection } from "./fields";
import { OwnerLine } from "./OwnerLine";
import { activeBoats, pageRights } from "./trip-page-rules";
import { useTripEditMode } from "./TripEditMode";
import { useTripRunner } from "./TripRunner";

type Boat = TripPageVM["boats"][number];

/** The zone staff work in: times elsewhere say their zone. */
const HOME_ZONE = "America/New_York";

/** One fact in its inset cell: a quiet label over the value, with an action on the right. */
function Cell({
  label,
  children,
  action,
  className,
}: {
  label: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-[76px] min-w-0 items-center justify-between gap-3 rounded-2xl bg-glass-inset py-3 pl-[18px] pr-3",
        className
      )}
    >
      <div className="min-w-0">
        <span className="mb-0.5 block text-xs font-medium text-muted-foreground">{label}</span>
        <div className="min-w-0 text-[15px] font-semibold leading-snug text-foreground">{children}</div>
      </div>
      {action}
    </div>
  );
}

function Muted({ children }: { children: ReactNode }) {
  return <span className="font-medium text-muted-foreground">{children}</span>;
}

/**
 * Trip details (PORTALS 9.3, the September round 3 layout): per boat, the
 * boat, its captain and crew on the first row, the owner line under them,
 * then from and to, guests, pickup and the occasion, then the guest's and
 * the staff's notes. Captain, crew, the owner's answer and the staff notes
 * work in place; Edit trip turns the panel into the form, with Add a boat
 * at its bottom. A second boat makes one compact block per boat.
 */
export function TripDetailsPanel({
  trip,
  crew,
}: {
  trip: TripPageVM;
  crew: CrewOption[];
}) {
  const { editing } = useTripEditMode();
  const rights = pageRights(trip);
  const boats = activeBoats(trip);
  const dropped = trip.boats.filter((b) => b.removedAt !== null);
  const many = boats.length > 1;

  return (
    <GlassPanel title={<span className="text-[15px]">Trip details</span>} className="gap-4">
      {editing && rights.editOpen ? (
        <DetailsForm trip={trip} />
      ) : (
        <div className="flex flex-col gap-2.5">
          {boats.map((b) => (
            <BoatBlock key={b.tripBoatId} trip={trip} boat={b} crew={crew} many={many} editable={rights.editOpen} />
          ))}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-6">
            {many && trip.occasion ? (
              <Cell label="Occasion" className="sm:col-span-6">
                {trip.occasion}
              </Cell>
            ) : null}
            <Notes key={trip.staffNotes ?? ""} trip={trip} editable={rights.editOpen} />
          </div>
          {dropped.length > 0 ? (
            <div className="space-y-1 px-1 pt-1 text-xs text-muted-foreground">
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
  crew: CrewOption[];
  many: boolean;
  editable: boolean;
}) {
  const [dialog, setDialog] = useState<"swap" | "drop" | null>(null);
  const isAdmin = trip.viewer.basePath === "/admin/trips";
  const canDrop = activeBoats(trip).length > 1;
  const tz = trip.timezone;
  const sameDay =
    formatInTimeZone(boat.startsAt, tz, "yyyy-MM-dd") === formatInTimeZone(boat.endsAt, tz, "yyyy-MM-dd");
  const zone = tz === HOME_ZONE ? "" : ` ${formatInTimeZone(boat.startsAt, tz, "zzz")}`;
  const length = lengthWords(boat.startsAt, boat.endsAt);

  return (
    <div className={cn("grid grid-cols-1 gap-2.5 sm:grid-cols-6", many && "border-b border-glass-border pb-2.5")}>
      <Cell
        label={many ? `Boat ${activeBoats(trip).indexOf(boat) + 1}` : "Boat"}
        className="sm:col-span-2"
        action={
          editable ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="glass"
                  size="icon"
                  className="size-9 shrink-0 border-0"
                  aria-label={`More for ${boat.boatName}`}
                >
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="rounded-xl">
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
                    Drop boat
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null
        }
      >
        {isAdmin ? (
          <Link href={`/admin/boats/${boat.boatId}`} className="hover:underline">
            {boat.boatName}
          </Link>
        ) : (
          boat.boatName
        )}
        {boat.model ? <Muted> · {boat.model}</Muted> : null}
      </Cell>
      <Cell label="Captain" className="sm:col-span-2">
        <CaptainControl tripId={trip.tripId} boat={boat} editable={editable} />
      </Cell>
      <Cell label="Crew" className="sm:col-span-2">
        <CrewControl tripId={trip.tripId} boat={boat} crew={crew} editable={editable} />
      </Cell>

      <OwnerLine trip={trip} boat={boat} editable={editable} />

      <Cell label="From" className="sm:col-span-3">
        {formatInTimeZone(boat.startsAt, tz, "EEE MMM d, h:mm a")}
        {zone ? <Muted>{zone}</Muted> : null}
      </Cell>
      <Cell label="To" className="sm:col-span-3">
        {formatInTimeZone(boat.endsAt, tz, sameDay ? "h:mm a" : "EEE MMM d, h:mm a")}
        {length ? <Muted> · {length}</Muted> : null}
      </Cell>

      <Cell label="Guests" className="sm:col-span-2">
        <span className="tabular-nums">{boat.guestCount}</span>
      </Cell>
      <Cell label="Pickup" className={many ? "sm:col-span-4" : "sm:col-span-2"}>
        {boat.pickupLocation || <Muted>Not set</Muted>}
      </Cell>
      {!many ? (
        <Cell label="Occasion" className="sm:col-span-2">
          {trip.occasion || <Muted>None</Muted>}
        </Cell>
      ) : null}

      {boat.importClash ? (
        <p className="flex items-center gap-2 rounded-2xl bg-warning-soft px-4 py-2.5 text-xs text-foreground sm:col-span-6">
          <AlertTriangle className="size-3.5 shrink-0 text-warning" />
          Clashes with an event on {boat.boatName}&apos;s own calendar. Check with the owner.
        </p>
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

/** The guest's notes, read; the staff's, written in place (saved when you leave the box). */
function Notes({ trip, editable }: { trip: TripPageVM; editable: boolean }) {
  const run = useTripRunner();
  const [saved, setSaved] = useState(trip.staffNotes ?? "");
  const [text, setText] = useState(trip.staffNotes ?? "");

  async function save() {
    if (text.trim() === saved.trim()) return;
    const r = await run(() => updateTripDetailsAction({ tripId: trip.tripId, staffNotes: text }), {
      quiet: true,
    });
    if (r.ok) setSaved(text);
  }

  return (
    <>
      <div className="flex min-w-0 flex-col gap-1.5 rounded-2xl bg-glass-inset px-[18px] pb-4 pt-3.5 sm:col-span-3">
        <span className="text-xs font-medium text-muted-foreground">Guest notes</span>
        <p className="whitespace-pre-wrap text-sm text-foreground/85">
          {trip.guestNotes || <span className="text-muted-foreground">None</span>}
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5 rounded-2xl bg-glass-inset px-[18px] pb-4 pt-3.5 sm:col-span-3">
        <label htmlFor={`staff-notes-${trip.tripId}`} className="text-xs font-medium text-muted-foreground">
          Staff notes
        </label>
        {editable ? (
          <Textarea
            id={`staff-notes-${trip.tripId}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => void save()}
            rows={3}
            placeholder="Staff only"
            className="resize-none rounded-xl border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
          />
        ) : (
          <p className="whitespace-pre-wrap text-sm text-foreground/85">
            {trip.staffNotes || <span className="text-muted-foreground">None</span>}
          </p>
        )}
      </div>
    </>
  );
}

type BoatDraft = { startsAt: string; endsAt: string; guests: string; pickup: string };

/** Edit trip: each boat's times, guests and pickup, the trip's notes and channel, and Add a boat. */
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
  const [adding, setAdding] = useState(false);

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
      <Button
        type="button"
        variant="glass"
        className="h-11 w-full gap-1.5 border-0"
        onClick={() => setAdding(true)}
      >
        <Plus className="size-4" />
        Add a boat
      </Button>
      {adding ? <AddBoatDialog trip={trip} open={adding} onOpenChange={setAdding} /> : null}
    </div>
  );
}
