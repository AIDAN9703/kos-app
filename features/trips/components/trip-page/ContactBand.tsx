"use client";

import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { assignTripAction, claimTripAction } from "../../trip.actions";
import type { TripPageVM } from "../../trip-page.types";
import { AssigneeControl } from "../shared/Assignee";
import { ContactLine } from "../shared/ContactLine";
import { useTripRunner } from "./TripRunner";

/**
 * The header's contact line (PORTALS 9.3), along its bottom: the guest's
 * email and phone (each copies on click), then on the right who it's
 * assigned to, changed in place (admins; the menu floats above the page),
 * or Claim for an unassigned trip. The lead page draws the same line, with
 * the phone in the same words: "+1 (724) 688-9698".
 */
export function ContactBand({
  trip,
  staff,
}: {
  trip: TripPageVM;
  /** Who the trip can be assigned to (trip:assign), else empty. */
  staff: { userId: string; name: string }[];
}) {
  const run = useTripRunner();
  const { customer, viewer } = trip;

  return (
    <ContactLine
      email={customer.email}
      phone={formatPhoneNumberForDisplay(customer.phone)}
      assignee={
        <AssigneeControl
          assigned={trip.staff}
          staff={staff}
          viewerId={viewer.userId}
          canAssign={viewer.canAssign}
          onAssign={(userId) => void run(() => assignTripAction(trip.tripId, userId))}
          onClaim={() => void run(() => claimTripAction(trip.tripId))}
        />
      }
    />
  );
}
