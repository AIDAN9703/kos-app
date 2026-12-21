"use client";

import {
  assignLock,
  assignOptions,
  type AssignChoices,
} from "@/features/pipeline/domain/assign-picker";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { assignTripAction } from "../../trip.actions";
import type { TripPageVM } from "../../trip-page.types";
import { AssigneeControl } from "../shared/Assignee";
import { ContactLine } from "../shared/ContactLine";
import { useTripRunner } from "./TripRunner";

/**
 * The header's contact line (PORTALS 9.3), along its bottom: the guest's
 * email and phone (each copies on click), then on the right who it's
 * assigned to, changed in place (admins; the menu floats above the page):
 * the admins, and for a super admin the guest's own broker. A broker's trip
 * reads only for a plain admin (assignLock). The lead page draws the same
 * line, with the phone in the same words: "+1 (305) 555-0142".
 */
export function ContactBand({
  trip,
  assign,
}: {
  trip: TripPageVM;
  /** Who the trip can be assigned to (trip:assign), else null. */
  assign: AssignChoices | null;
}) {
  const run = useTripRunner();
  const { customer, viewer } = trip;
  const assigned = trip.staff && { ...trip.staff, broker: assign?.assignedBroker ?? false };

  return (
    <ContactLine
      email={customer.email}
      phone={formatPhoneNumberForDisplay(customer.phone)}
      assignee={
        <AssigneeControl
          assigned={assigned}
          staff={
            assign ? assignOptions(assign.admins, assign.clientBroker, assign.movesBrokers) : []
          }
          viewerId={viewer.userId}
          canAssign={viewer.canAssign}
          lock={assign && assignLock(assigned, assign.movesBrokers, "trip")}
          onAssign={(userId) => void run(() => assignTripAction(trip.tripId, userId))}
        />
      }
    />
  );
}
