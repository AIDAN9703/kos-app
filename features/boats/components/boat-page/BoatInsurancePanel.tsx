"use client";

import { formatInTimeZone } from "date-fns-tz";
import { updateBoat } from "@/features/boats/boat.actions";
import { saveBoatBookingSettingsAction } from "@/features/boats/boat-rates.actions";
import { insuranceState, type InsuranceState } from "@/features/boats/domain/boat-page";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { localDate } from "@/shared/domain/local-time";
import { cn } from "@/shared/lib/utils/general-utils";
import { EditRow, RowField } from "./EditRow";

const CHIP: Record<Exclude<InsuranceState, "none">, string> = {
  ok: "bg-success-soft text-success ring-success/40",
  soon: "bg-warning-soft text-warning ring-warning/40",
  ended: "bg-destructive-soft text-destructive ring-destructive/40",
};

/**
 * Insurance (PORTALS 9.8): when the boat's cover ends, amber within 45 days
 * and red once it has (trips can't be booked after it), and the policy's
 * details. The date is the boat's local day; the door stores the end of it.
 */
export function BoatInsurancePanel({
  boatId,
  timezone,
  expiry,
  details,
  now,
}: {
  boatId: string;
  timezone: string;
  expiry: Date | null;
  details: string | null;
  now: Date;
}) {
  const state = insuranceState(expiry, now);
  return (
    <GlassPanel title="Insurance">
      <div className="flex flex-col">
        <EditRow
          label="Ends"
          value={
            state === "none" || !expiry ? (
              <span className="text-warning">Not set</span>
            ) : (
              <EndsChip state={state} expiry={expiry} timezone={timezone} />
            )
          }
          initial={expiry ? localDate(expiry, timezone) : ""}
          onSave={(day) => saveBoatBookingSettingsAction({ boatId, patch: { insuranceExpiry: day || null } })}
          edit={(draft, set) => (
            <RowField label="Last day it covers">
              <Input type="date" value={draft} onChange={(e) => set(e.target.value)} className="h-10 rounded-xl" />
            </RowField>
          )}
        />
        <EditRow
          label="Policy"
          stacked
          value={
            details ? (
              <p className="line-clamp-3 whitespace-pre-line">{details}</p>
            ) : (
              <span className="text-muted-foreground">No details yet</span>
            )
          }
          initial={details ?? ""}
          onSave={(text) => updateBoat(boatId, { insuranceInfo: text.trim() || null })}
          edit={(draft, set) => (
            <Textarea
              value={draft}
              onChange={(e) => set(e.target.value)}
              placeholder="Insurer, policy number, who to call"
              className="min-h-24 rounded-xl"
            />
          )}
        />
      </div>
    </GlassPanel>
  );
}

function EndsChip({ state, expiry, timezone }: { state: Exclude<InsuranceState, "none">; expiry: Date; timezone: string }) {
  return (
    <span className={cn("inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset", CHIP[state])}>
      {state === "ended" ? "Ended " : ""}
      {formatInTimeZone(expiry, timezone, "MMM d, yyyy")}
    </span>
  );
}
