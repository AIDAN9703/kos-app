import { portalCan, type StaffPortal } from "@/features/trips/staff-portal";
import type { PermissionRequest } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import type { PipelineScope } from "./queries/pipeline.reads";

/**
 * What Trips shows this viewer in this portal (staff-portal.ts's lens). In
 * /admin it's their own roles. In /brokers it's a broker's list even for an
 * admin: only their own leads and trips, no KOS keeps, owner pay or owners'
 * names, no "Broker" tags, and none of the team's steps from a row
 * (assigning, the owner's answer, captains, refunds). So the broker Trips
 * list and the broker Calendar agree. It only ever narrows; every action
 * keeps its own check.
 * Pure, so its test needs no database.
 */
export interface PipelineLens {
  /** Which rows the reads return: everything with view-all, else their own. */
  scope: PipelineScope;
  /** KOS keeps, owner pay and its flags, Stripe (trip:view-economics). */
  seesEconomics: boolean;
  /** Owners by name, and the Filters' owners (trip:view-all). */
  seesAllOwners: boolean;
  canAssign: boolean;
  /** Move a trip or lead to or from a broker (commission:manage, super admins). */
  movesBrokers: boolean;
  /** Change a trip at any stage (trip:edit); a broker's own stops at booking. */
  canEdit: boolean;
  /** The owner's answer and the captain (trip:confirm). */
  canConfirm: boolean;
  canRefund: boolean;
  /** Start a trip or a lead (trip:create): Trips' New, and a lead's Build the trip. */
  canCreate: boolean;
}

export function pipelineLens(
  user: Pick<SessionUser, "id" | "roles">,
  portal: StaffPortal
): PipelineLens {
  const lens = (request: PermissionRequest) => portalCan(user, portal, request);
  const viewAllTrips = lens({ trip: ["view-all"] });
  return {
    scope: {
      trips: { userId: user.id, viewAll: viewAllTrips },
      leads: lens({ inquiry: ["view"] })
        ? { userId: user.id, viewAll: lens({ inquiry: ["view-all"] }) }
        : null,
    },
    seesEconomics: lens({ trip: ["view-economics"] }),
    seesAllOwners: viewAllTrips,
    canAssign: lens({ trip: ["assign"] }),
    movesBrokers: lens({ commission: ["manage"] }),
    canEdit: lens({ trip: ["edit"] }),
    canConfirm: lens({ trip: ["confirm"] }),
    canRefund: lens({ payment: ["refund"] }),
    canCreate: lens({ trip: ["create"] }),
  };
}
