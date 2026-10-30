"use client";

import { FreeBoats, useFreeBoats } from "@/features/availability/components/FreeBoats";
import type { SlotLength } from "@/features/availability/domain/slot";
import type { SlotQuery } from "@/features/availability/fleet.types";
import { newTripHref } from "@/features/trips/components/composer/composer-href";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";

/**
 * Free boats for what the lead asked (PORTALS 9.3): Find a free boat's
 * answer for their date, time and group, up to 6. Use opens the composer
 * with the lead, the boat and the slot filled in. When they didn't say how
 * long, the title row says the length it looked for.
 */
export function LeadFreeBoats({
  inquiryId,
  query,
  assumedLength,
  tripsBase,
}: {
  inquiryId: string;
  /** Null until they give a date. */
  query: SlotQuery | null;
  /** The length searched for when they didn't give one. */
  assumedLength: SlotLength | null;
  /** "/admin/trips" or "/brokers/trips": the lead's portal, which the answer follows too. */
  tripsBase: "/admin/trips" | "/brokers/trips";
}) {
  // Under /brokers, even an admin gets a broker's answer (no KOS keeps; staff-portal.ts).
  const { state, retry } = useFreeBoats(query, tripsBase === "/admin/trips" ? "admin" : "broker");
  return (
    <GlassPanel
      title="Free boats"
      aside={
        assumedLength !== null ? (
          <span className="text-[13px] text-muted-foreground">
            {assumedLength === "day" ? "Assuming a full day" : `Assuming ${assumedLength} hours`}
          </span>
        ) : null
      }
    >
      <FreeBoats
        state={state}
        onRetry={retry}
        layout="rows"
        columns={2}
        limit={6}
        idle={<EmptyLine>Free boats show once they give a date.</EmptyLine>}
        action={{
          kind: "link",
          label: "Use",
          href: (boat) =>
            newTripHref(
              {
                leadId: inquiryId,
                boatId: boat.boatId,
                startsAt: boat.startsAt,
                length: query?.length ?? null,
                guests: query?.guests ?? null,
              },
              tripsBase
            ),
        }}
      />
    </GlassPanel>
  );
}
