"use client";

import Link from "next/link";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { Button } from "@/shared/components/ui/button";
import { adminInitials } from "@/shared/lib/utils/people-display";
import { claimTripAction } from "../../trip.actions";
import { CHANNEL_LABELS } from "../../trip-presentation";
import type { TripPageVM } from "../../trip-page.types";
import { useTripRunner } from "./TripRunner";

/**
 * Who the trip is for and who runs it, on one line under the header:
 * email and phone (copy on click), who it's assigned to (or Claim), who brought
 * it, and where it came from. The customer's own page holds their details.
 */
export function ContactBand({ trip }: { trip: TripPageVM }) {
  const run = useTripRunner();
  const { customer, staff, viewer } = trip;
  const customerHref =
    viewer.basePath === "/admin/trips" ? `/admin/customers/${customer.id}` : null;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm sm:pl-20">
      {customer.email ? (
        <CopyableText value={customer.email} label="email" className="text-sm text-foreground" />
      ) : (
        <span className="text-muted-foreground">No email</span>
      )}
      {customer.phone ? (
        <CopyableText value={customer.phone} label="phone" className="text-sm text-foreground" />
      ) : null}
      <span className="flex items-center gap-1.5">
        <span className="text-muted-foreground">Assigned to</span>
        {staff ? (
          <>
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-[9px] font-semibold text-foreground">
              {adminInitials(staff.name) || "?"}
            </span>
            <span className="font-semibold">{staff.name}</span>
          </>
        ) : (
          <>
            <span className="rounded-full bg-destructive-soft px-2 py-0.5 text-[10px] font-semibold text-destructive">
              Unassigned
            </span>
            <Button
              variant="glass"
              size="sm"
              className="h-7 border-0 px-3 text-xs"
              onClick={() => void run(() => claimTripAction(trip.tripId))}
            >
              Claim
            </Button>
          </>
        )}
      </span>
      {trip.broughtBy ? (
        <span>
          <span className="text-muted-foreground">Brought by </span>
          <span className="font-medium">{trip.broughtBy.name}</span>
        </span>
      ) : null}
      <span className="text-muted-foreground">{CHANNEL_LABELS[trip.channel]}</span>
      {customer.hasAccount ? <span className="text-muted-foreground">Has an account</span> : null}
      {customerHref ? (
        <Link href={customerHref} className="text-primary-strong hover:underline">
          Customer page
        </Link>
      ) : null}
    </div>
  );
}
