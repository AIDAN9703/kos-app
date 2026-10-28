"use client";

import { formatInTimeZone } from "date-fns-tz";
import { updateBoat } from "@/features/boats/boat.actions";
import { saveBoatBookingSettingsAction } from "@/features/boats/boat-rates.actions";
import { insuranceState, type InsuranceState } from "@/features/boats/domain/boat-page";
import { GlassPanel } from "@/shared/admin/components/glass";
import { ImageUpload } from "@/shared/components/ui/image-upload";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { localDate } from "@/shared/domain/local-time";
import type { ActionResponse } from "@/shared/lib/types/types";
import { cn } from "@/shared/lib/utils/general-utils";
import { EditRow, RowField } from "./EditRow";

const CHIP: Record<Exclude<InsuranceState, "none">, string> = {
  ok: "bg-success-soft text-success ring-success/40",
  soon: "bg-warning-soft text-warning ring-warning/40",
  ended: "bg-destructive-soft text-destructive ring-destructive/40",
};

/** One insurance field saved: the end date as a day on the boat's clock, the details, the policy. */
export type InsuranceSave = (
  boatId: string,
  patch: { insuranceExpiry?: string | null; insuranceInfo?: string | null; insuranceDocumentUrl?: string | null }
) => Promise<ActionResponse<unknown>>;

/** Staff's doors: the date is a booking setting (it stops bookings), the rest listing details. */
const staffSave: InsuranceSave = (boatId, patch) =>
  patch.insuranceExpiry !== undefined
    ? saveBoatBookingSettingsAction({ boatId, patch: { insuranceExpiry: patch.insuranceExpiry } })
    : updateBoat(boatId, patch);

/**
 * Insurance (PORTALS 9.8, 4.2): when the boat's cover ends, amber within 45
 * days and red once it has (trips can't be booked after it), the policy's
 * details and the policy itself (a PDF or a photo). The date is the boat's
 * local day; the door stores the end of it. The owner portal passes its own
 * save. The policy is a private file: View the policy opens it through
 * /api/boats/[id]/insurance, which checks who's asking and signs a link
 * that expires.
 */
export function BoatInsurancePanel({
  boatId,
  timezone,
  expiry,
  details,
  document,
  now,
  save = staffSave,
}: {
  boatId: string;
  timezone: string;
  expiry: Date | null;
  details: string | null;
  /** The uploaded policy; the row shows only when given (null = none yet). */
  document?: string | null;
  now: Date;
  save?: InsuranceSave;
}) {
  const state = insuranceState(expiry, now);
  return (
    <GlassPanel title="Insurance">
      <div id="insurance" className="flex scroll-mt-4 flex-col">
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
          onSave={(day) => save(boatId, { insuranceExpiry: day || null })}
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
          onSave={(text) => save(boatId, { insuranceInfo: text.trim() || null })}
          edit={(draft, set) => (
            <Textarea
              value={draft}
              onChange={(e) => set(e.target.value)}
              placeholder="Insurer, policy number, who to call"
              className="min-h-24 rounded-xl"
            />
          )}
        />
        {document !== undefined ? (
          <EditRow
            label="Document"
            value={
              document ? (
                <a
                  href={`/api/boats/${boatId}/insurance`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-foreground underline underline-offset-4"
                >
                  View the policy
                </a>
              ) : (
                <span className="text-muted-foreground">Not uploaded</span>
              )
            }
            initial={document ?? ""}
            onSave={(url) => save(boatId, { insuranceDocumentUrl: url || null })}
            edit={(draft, set) => (
              <div className="flex flex-wrap items-center gap-3">
                <ImageUpload
                  type="insurance"
                  entityId={boatId}
                  buttonText={draft ? "Replace the file" : "Upload the policy"}
                  variant="glass"
                  className="rounded-full"
                  onUploadComplete={(url) => set(url)}
                />
                {draft && draft !== document ? (
                  <span className="text-sm text-muted-foreground">File uploaded</span>
                ) : null}
              </div>
            )}
          />
        ) : null}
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
