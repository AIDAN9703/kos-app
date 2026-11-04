"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import { AlertTriangle, ArrowLeftRight, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { EditRow, InfoRow, RowField } from "@/shared/components/EditRow";
import { Button } from "@/shared/components/ui/button";
import { DateTimePicker } from "@/shared/components/ui/date-time-picker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";
import type { Channel } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { lengthWords } from "../../domain/money-card-facts";
import { priceTripAction, updateTripDetailsAction } from "../../trip.actions";
import { CHANNEL_LABELS, channelChoices } from "../../trip-presentation";
import type { CrewOption, TripPageVM } from "../../trip-page.types";
import { dayWords, timeWords } from "../shared/when-words";
import { AddBoatDialog, DropBoatDialog, SwapBoatDialog } from "./BoatDialogs";
import { CaptainControl, CrewControl } from "./CrewControls";
import { OwnerLine } from "./OwnerLine";
import { activeBoats, pageRights } from "./trip-page-rules";
import { TRIP_DETAILS_ID, useTripEditing } from "./TripEditing";
import { useTripRunner } from "./TripRunner";

type Boat = TripPageVM["boats"][number];

/** The zone staff work in: times elsewhere say their zone. */
const HOME_ZONE = "America/New_York";

function Muted({ children }: { children: ReactNode }) {
  return <span className="font-medium text-muted-foreground">{children}</span>;
}

/** A small heading over a group of rows. */
function GroupTitle({ children }: { children: ReactNode }) {
  return <h3 className="pb-1 pt-1 text-[13px] font-semibold text-foreground/85">{children}</h3>;
}

/**
 * Saves one row through the trip runner (it asks "continue anyway?" on a
 * broken booking rule) and hands EditRow the answer, so the row shows the
 * error itself. EditRow refreshes the page after a save.
 */
function useSaveDetails(tripId: string) {
  const run = useTripRunner();
  const { toast } = useToast();
  return async (patch: Record<string, unknown>): Promise<ActionResponse<unknown>> => {
    // A request that fails outright (offline, a deploy) becomes the row's
    // error, so its Save and Cancel work again.
    const r = await run(
      (ack) => updateTripDetailsAction({ tripId, ...patch, acknowledgeWarnings: ack }),
      { quiet: true, refresh: false, inlineError: true }
    ).catch(() => ({ ok: false as const, error: "We couldn't save that. Please try again." }));
    if (!r.ok) return { success: false, error: r.error };
    // A new time on a Confirmed trip drops it back to Reserved: say so, as the old form's toast did.
    if (r.data.backToReserved) {
      toast({ title: "Trip saved. It's back to Reserved: get the owner's OK again." });
    }
    return { success: true };
  };
}

/**
 * Trip details (PORTALS 9.3, reworked 2026-10-28 after Aidan's walkthrough):
 * one row per fact, each with its own pencil, the way the boat page edits.
 * Per boat: the boat (⋯ to change or drop it), captain, crew and the
 * owner's answer, then when, guests and pickup; then the trip's occasion,
 * where it came in, and the guest's and staff's notes. A new length
 * reprices a boat on its rate (as Done did); one priced by hand, or on a
 * booked trip (so staff can choose to tell the guest), opens the price
 * editor. A second boat makes one group per boat. A broker's pencils go
 * once the trip is booked, and the captain and crew are the team's.
 */
export function TripDetailsPanel({ trip, crew }: { trip: TripPageVM; crew: CrewOption[] }) {
  const rights = pageRights(trip);
  const boats = activeBoats(trip);
  const dropped = trip.boats.filter((b) => b.removedAt !== null);
  const many = boats.length > 1;
  const [adding, setAdding] = useState(false);
  const editable = rights.editOpen;

  return (
    // The panel's radius, for showDetails' ring.
    <div id={TRIP_DETAILS_ID} className="scroll-mt-6 rounded-panel">
      <GlassPanel
        title="Trip details"
        rows
        aside={
          editable ? (
            <Button type="button" variant="glass" size="pill-sm" onClick={() => setAdding(true)}>
              <Plus />
              Add a boat
            </Button>
          ) : null
        }
      >
        <div className="grid grid-cols-1 gap-x-10 gap-y-4 lg:grid-cols-2">
          {boats.map((b, i) => (
            <BoatRows
              key={b.tripBoatId}
              trip={trip}
              boat={b}
              crew={crew}
              title={many ? `Boat ${i + 1}` : null}
              editable={editable}
            />
          ))}
          <AboutRows trip={trip} editable={editable} />
        </div>
        {dropped.length > 0 ? (
          <div className="flex flex-col gap-1 border-t border-glass-border py-3 text-xs text-muted-foreground">
            {dropped.map((b) => (
              <p key={b.tripBoatId}>
                <span className="font-medium text-foreground/80">{b.boatName}</span> was dropped
                {b.removedReason ? `: ${b.removedReason}` : ""}
              </p>
            ))}
          </div>
        ) : null}
      </GlassPanel>
      {adding ? <AddBoatDialog trip={trip} open={adding} onOpenChange={setAdding} /> : null}
    </div>
  );
}

/** One boat's rows: two groups side by side on a wide screen (who, its owner among them, then when). */
function BoatRows({
  trip,
  boat,
  crew,
  title,
  editable,
}: {
  trip: TripPageVM;
  boat: Boat;
  crew: CrewOption[];
  title: string | null;
  editable: boolean;
}) {
  const [dialog, setDialog] = useState<"swap" | "drop" | null>(null);
  const [now] = useState(() => new Date());
  const { openPrice } = useTripEditing();
  const save = useSaveDetails(trip.tripId);
  const isAdmin = trip.viewer.basePath === "/admin/trips";
  // Who sails it is the team's (trip:confirm), at any stage the trip is open.
  const crewEditable = editable && trip.viewer.canConfirm;
  const canDrop = activeBoats(trip).length > 1;
  const canPrice = pageRights(trip).canPrice;
  const priced = trip.lines.some((l) => l.kind === "CHARTER" && l.tripBoatId === boat.tripBoatId);
  const run = useTripRunner();
  // On its rate: one charter line that is this length's rate (PriceEditor's own test).
  const charters = trip.lines.filter(
    (l) => l.kind === "CHARTER" && l.tripBoatId === boat.tripBoatId
  );
  const onRate =
    boat.rateCharter !== null &&
    charters.length === 1 &&
    charters[0].unitCents === boat.rateCharter.unitCents &&
    charters[0].quantity === boat.rateCharter.quantity;
  const booked =
    trip.stage === "RESERVED" || trip.stage === "CONFIRMED" || trip.stage === "COMPLETED";

  // What Done did after the details: price a boat on its rate for its new
  // length. Add-ons go in full (priceTrip replaces them); the discount, other
  // lines and cleaning are kept. Only on a trip that isn't booked: a booked
  // one opens the price editor, where staff can untick "Tell the guest".
  async function repriceFromRate() {
    const r = await run((ack) =>
      priceTripAction({
        tripId: trip.tripId,
        boats: [{ tripBoatId: boat.tripBoatId, useRate: true }],
        addOns: trip.lines
          .filter((l) => l.kind === "ADD_ON")
          .map((l) => ({
            tripBoatId: l.tripBoatId,
            addOnId: l.addOnId,
            label: l.label,
            quantity: l.quantity,
            unitCents: l.unitCents,
          })),
        notifyGuest: booked,
        acknowledgeWarnings: ack,
      })
    );
    // Not repriced (a warning declined, an error): the editor says Save prices it from the rate.
    if (!r.ok) openPrice([boat.tripBoatId]);
  }
  const tz = trip.timezone;
  const sameDay =
    formatInTimeZone(boat.startsAt, tz, "yyyy-MM-dd") ===
    formatInTimeZone(boat.endsAt, tz, "yyyy-MM-dd");
  const zone = tz === HOME_ZONE ? "" : ` ${formatInTimeZone(boat.startsAt, tz, "zzz")}`;
  const length = lengthWords(boat.startsAt, boat.endsAt);
  const lengthMs = boat.endsAt.getTime() - boat.startsAt.getTime();
  // "Wed, Oct 28, 9:00 AM–5:00 PM" (the header's words): a narrow row wraps
  // after the day, never inside the times.
  const dayOf = (d: Date) => `${dayWords(d, tz, now)}, `;
  const timeOf = (d: Date) => timeWords(d, tz);
  const when = sameDay ? (
    <>
      {dayOf(boat.startsAt)}
      <span className="whitespace-nowrap">
        {timeOf(boat.startsAt)}–{timeOf(boat.endsAt)}
      </span>
    </>
  ) : (
    <>
      {dayOf(boat.startsAt)}
      <span className="whitespace-nowrap">{timeOf(boat.startsAt)}</span> – {dayOf(boat.endsAt)}
      <span className="whitespace-nowrap">{timeOf(boat.endsAt)}</span>
    </>
  );

  const boatMenu = editable ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`More for ${boat.boatName}`}
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground data-[state=open]:bg-glass-strong"
        >
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onSelect={() => setDialog("swap")}>
          <ArrowLeftRight />
          Change boat
        </DropdownMenuItem>
        {canDrop ? (
          <DropdownMenuItem
            onSelect={() => setDialog("drop")}
            className="text-destructive focus:text-destructive"
          >
            <Trash2 />
            Drop boat
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;

  return (
    <>
      <div className="min-w-0">
        {title ? <GroupTitle>{title}</GroupTitle> : null}
        <InfoRow
          label="Boat"
          value={
            <span className="min-w-0">
              {isAdmin ? (
                <Link
                  href={`/admin/boats/${boat.boatId}`}
                  className="underline-offset-4 hover:underline"
                >
                  {boat.boatName}
                </Link>
              ) : (
                boat.boatName
              )}
              {boat.model && !boat.boatName.toLowerCase().includes(boat.model.toLowerCase()) ? (
                <Muted> · {boat.model}</Muted>
              ) : null}
            </span>
          }
          action={boatMenu}
          slot={editable}
        />
        <InfoRow
          label="Captain"
          value={<CaptainControl tripId={trip.tripId} boat={boat} editable={crewEditable} />}
          slot={editable}
        />
        <InfoRow
          label="Crew"
          value={
            <CrewControl tripId={trip.tripId} boat={boat} crew={crew} editable={crewEditable} />
          }
          slot={editable}
        />
        <OwnerLine trip={trip} boat={boat} editable={editable} />
      </div>

      <div className="min-w-0">
        {title ? <GroupTitle>{boat.boatName}</GroupTitle> : null}
        <EditRow
          label="When"
          readOnly={!editable}
          value={
            <span>
              {when}
              {zone ? <Muted>{zone}</Muted> : null}
              {length ? (
                <span className="block text-xs font-medium text-muted-foreground">{length}</span>
              ) : null}
            </span>
          }
          initial={{ startsAt: boat.startsAt.toISOString(), endsAt: boat.endsAt.toISOString() }}
          edit={(d, set) => (
            <div className="grid gap-3">
              <RowField
                label="Start, the boat's local time"
                htmlFor={`when-start-${boat.tripBoatId}`}
              >
                <DateTimePicker
                  id={`when-start-${boat.tripBoatId}`}
                  value={d.startsAt}
                  onChange={(v) => set({ ...d, startsAt: v })}
                  timeZone={tz}
                />
              </RowField>
              <RowField label="End" htmlFor={`when-end-${boat.tripBoatId}`}>
                <DateTimePicker
                  id={`when-end-${boat.tripBoatId}`}
                  value={d.endsAt}
                  onChange={(v) => set({ ...d, endsAt: v })}
                  timeZone={tz}
                />
              </RowField>
            </div>
          )}
          onSave={(d) =>
            save({
              boats: [{ tripBoatId: boat.tripBoatId, startsAt: d.startsAt, endsAt: d.endsAt }],
            })
          }
          onSaved={(d) => {
            // A new length changes what the rate charges: a boat on its rate is
            // repriced now; one priced by hand, or any boat on a booked trip, opens
            // the price so staff check it (and choose whether to tell the guest).
            // A broker's move was already priced from the rate (rule 13).
            const next = Date.parse(d.endsAt) - Date.parse(d.startsAt);
            if (!canPrice || !priced || !Number.isFinite(next) || next === lengthMs) return;
            if (!onRate || booked) openPrice([boat.tripBoatId]);
            else if (trip.viewer.canDiscount) void repriceFromRate();
          }}
        />
        <EditRow
          label="Guests"
          readOnly={!editable}
          value={<span className="tabular-nums">{boat.guestCount}</span>}
          initial={String(boat.guestCount)}
          edit={(d, set) => (
            <Input
              type="number"
              min={1}
              inputMode="numeric"
              value={d}
              onChange={(e) => set(e.target.value)}
              aria-label="Guests"
              className="sm:max-w-40"
              autoFocus
            />
          )}
          onSave={(d) => {
            const guests = Number.parseInt(d, 10);
            if (!(guests >= 1))
              return Promise.resolve({ success: false, error: "Enter how many guests." });
            return save({ boats: [{ tripBoatId: boat.tripBoatId, guestCount: guests }] });
          }}
        />
        <EditRow
          label="Pickup"
          readOnly={!editable}
          value={boat.pickupLocation || <Muted>Not set</Muted>}
          initial={boat.pickupLocation ?? ""}
          edit={(d, set) => (
            <Input
              value={d}
              onChange={(e) => set(e.target.value)}
              placeholder="Marina or dock"
              aria-label="Pickup"
              autoFocus
            />
          )}
          onSave={(d) => save({ boats: [{ tripBoatId: boat.tripBoatId, pickupLocation: d }] })}
        />
        {boat.importClash ? (
          <p className="mt-2 flex items-center gap-2 rounded-xl bg-warning-soft px-3 py-2.5 text-xs text-foreground">
            <AlertTriangle className="size-3.5 shrink-0 text-warning" />
            Clashes with an event on {boat.boatName}&apos;s own calendar. Check with the owner.
          </p>
        ) : null}
      </div>

      {dialog === "swap" ? (
        <SwapBoatDialog
          tripId={trip.tripId}
          boat={boat}
          open
          onOpenChange={() => setDialog(null)}
        />
      ) : null}
      {dialog === "drop" ? (
        <DropBoatDialog
          tripId={trip.tripId}
          boat={boat}
          open
          onOpenChange={() => setDialog(null)}
        />
      ) : null}
    </>
  );
}

/** The trip's own facts: occasion, where it came in, and the two notes. */
function AboutRows({ trip, editable }: { trip: TripPageVM; editable: boolean }) {
  const save = useSaveDetails(trip.tripId);
  return (
    <>
      <div className="min-w-0">
        <GroupTitle>About the trip</GroupTitle>
        <EditRow
          label="Occasion"
          readOnly={!editable}
          value={trip.occasion || <Muted>None</Muted>}
          initial={trip.occasion ?? ""}
          edit={(d, set) => (
            <Input
              value={d}
              onChange={(e) => set(e.target.value)}
              placeholder="Birthday, bachelorette, sunset cruise"
              aria-label="Occasion"
              autoFocus
            />
          )}
          onSave={(d) => save({ occasion: d })}
        />
        <EditRow<Channel>
          label="Came in by"
          readOnly={!editable}
          value={CHANNEL_LABELS[trip.channel]}
          initial={trip.channel}
          edit={(d, set) => (
            <Select value={d} onValueChange={(v) => set(v as Channel)}>
              <SelectTrigger aria-label="Came in by" className="sm:max-w-60">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {channelChoices(trip.viewer.canDiscount, trip.channel).map((c) => (
                  <SelectItem key={c} value={c}>
                    {CHANNEL_LABELS[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          onSave={(d) => save({ channel: d })}
        />
      </div>
      <div className="min-w-0">
        <GroupTitle>Notes</GroupTitle>
        <EditRow
          label="From the guest"
          stacked
          readOnly={!editable}
          value={
            <p className="whitespace-pre-wrap text-foreground/90">
              {trip.guestNotes || <Muted>None</Muted>}
            </p>
          }
          initial={trip.guestNotes ?? ""}
          edit={(d, set) => (
            <Textarea
              value={d}
              onChange={(e) => set(e.target.value)}
              rows={3}
              placeholder="Celebrating a 40th, would love the sandbar"
              aria-label="From the guest"
              autoFocus
            />
          )}
          onSave={(d) => save({ guestNotes: d })}
        />
        <EditRow
          label="Staff notes"
          stacked
          readOnly={!editable}
          value={
            <p className="whitespace-pre-wrap text-foreground/90">
              {trip.staffNotes || <Muted>None</Muted>}
            </p>
          }
          initial={trip.staffNotes ?? ""}
          edit={(d, set) => (
            // The hint under the box, as a Field puts it.
            <div className="flex flex-col gap-1.5">
              <Textarea
                value={d}
                onChange={(e) => set(e.target.value)}
                rows={3}
                placeholder="Repeat client, prefers the Azimut"
                aria-label="Staff notes"
                aria-describedby="staff-notes-hint"
                autoFocus
              />
              <p id="staff-notes-hint" className="text-xs text-muted-foreground">
                Only staff see these.
              </p>
            </div>
          )}
          onSave={(d) => save({ staffNotes: d })}
        />
      </div>
    </>
  );
}
