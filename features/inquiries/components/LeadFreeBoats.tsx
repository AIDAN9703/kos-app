"use client";

import { FreeBoats, useFreeBoats } from "@/features/availability/components/FreeBoats";
import type { SlotQuery } from "@/features/availability/fleet.types";
import { newTripHref } from "@/features/trips/components/composer/composer-href";
import { GlassPanel } from "@/shared/admin/components/glass";

/**
 * Free boats for what the lead asked (PORTALS 9.3): Find a free boat's
 * answer for their date, time and group, up to 6. Use opens the composer
 * with the lead, the boat and the slot filled in.
 */
export function LeadFreeBoats({
  inquiryId,
  query,
  tripsBase,
}: {
  inquiryId: string;
  /** Null until they give a date. */
  query: SlotQuery | null;
  /** "/admin/trips" or "/brokers/trips". */
  tripsBase: string;
}) {
  const { state, retry } = useFreeBoats(query);
  return (
    <GlassPanel title="Free boats">
      <FreeBoats
        state={state}
        onRetry={retry}
        layout="rows"
        columns={2}
        limit={6}
        idle={<p className="text-sm text-muted-foreground">Free boats show once they give a date.</p>}
        action={{
          kind: "link",
          label: "Use",
          tone: "glass",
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
