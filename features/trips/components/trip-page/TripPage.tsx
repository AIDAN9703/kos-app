import { formatDistanceToNowStrict } from "date-fns";
import Image from "next/image";
import { Ship } from "lucide-react";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { formatCents } from "@/shared/money/cents";
import type { CrewOption, TripPageVM } from "../../trip-page.types";
import { BreakdownPanel } from "./BreakdownPanel";
import { ContactBand } from "./ContactBand";
import { EconomicsPanel } from "./EconomicsPanel";
import { PaymentsPanel } from "./PaymentsPanel";
import { PriceEditor } from "./PriceEditor";
import { StatusLine } from "./StatusLine";
import { TripDetailsPanel } from "./TripDetailsPanel";
import { TripEditModeProvider } from "./TripEditMode";
import { TripHeaderActions } from "./TripHeaderActions";
import { TripRunnerProvider } from "./TripRunner";
import { TripTimeline } from "./TripTimeline";

/** The one number the header shows for the trip's stage. */
function headline(trip: TripPageVM): { label: string; cents: number } | null {
  const m = trip.money;
  if (m.refundDueCents > 0) return { label: "Refund due", cents: m.refundDueCents };
  switch (trip.stage) {
    case "REQUESTED":
    case "QUOTED":
      return m.totalCents > 0 ? { label: "Total", cents: m.totalCents } : null;
    case "RESERVED":
    case "CONFIRMED":
    case "COMPLETED":
      return m.balanceCents > 0
        ? { label: "Balance due", cents: m.balanceCents }
        : { label: "Paid", cents: m.paidCents };
    case "CANCELLED":
      return m.paidCents > 0 ? { label: "Paid", cents: m.paidCents } : null;
    case "LOST":
      return null;
  }
}

/**
 * The staff trip page, in the booking page's design of 2026-09: the customer
 * as the header (trip reference above the name, the boat's photo), the
 * contact band, then a status line with the next step instead of a stepper.
 * Left: the trip (boats, captain, crew and the owner's OK per boat), and
 * the economics for admins. Right: the money (breakdown, payments), then
 * the timeline, sticky. Edit trip turns the left column into the forms
 * (details and price); the breakdown stays read-only. Nothing is shown twice.
 */
export function TripPage({
  trip,
  crew,
  staff,
}: {
  trip: TripPageVM;
  /** Captains and crew who can be put on a boat. */
  crew: { captains: CrewOption[]; crew: CrewOption[] };
  /** Who the trip can be assigned to (viewers with trip:assign), else empty. */
  staff: { userId: string; name: string }[];
}) {
  const head = headline(trip);
  const photo = trip.boats.find((b) => b.removedAt === null && b.image)?.image ?? null;
  const back = trip.viewer.basePath === "/admin/trips" ? "/admin/trips" : "/brokers";

  return (
    <TripRunnerProvider>
      <TripEditModeProvider>
        <GlassPage>
          <GlassHeader
            back={back}
            leading={
              <span className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-glass-strong ring-2 ring-glass-border">
                {photo ? (
                  <Image src={photo} alt="" fill sizes="64px" className="object-cover" />
                ) : (
                  <Ship className="size-6 text-muted-foreground" />
                )}
              </span>
            }
            eyebrow={`Trip ${trip.tripRef}`}
            title={trip.customer.name || "Unnamed guest"}
            meta={
              <span>
                Created{" "}
                <span className="tabular-nums">{formatDistanceToNowStrict(trip.createdAt)} ago</span>
              </span>
            }
            actions={
              <>
                {head ? (
                  <div className="mr-3 text-right">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      {head.label}
                    </p>
                    <p className="text-2xl font-semibold tabular-nums text-foreground">
                      {formatCents(head.cents)}
                    </p>
                  </div>
                ) : null}
                <TripHeaderActions trip={trip} staff={staff} />
              </>
            }
          />
          <ContactBand trip={trip} />
          <StatusLine trip={trip} />

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
              <TripDetailsPanel trip={trip} crew={crew} />
              <PriceEditor trip={trip} />
              {trip.viewer.canSeeEconomics ? <EconomicsPanel trip={trip} /> : null}
            </div>
            <div className="flex min-w-0 flex-col gap-4">
              <BreakdownPanel trip={trip} />
              <PaymentsPanel trip={trip} />
              {/* Sticks a little below the top bar while the left side scrolls. */}
              <TripTimeline trip={trip} className="lg:sticky lg:top-6" />
            </div>
          </div>
        </GlassPage>
      </TripEditModeProvider>
    </TripRunnerProvider>
  );
}
