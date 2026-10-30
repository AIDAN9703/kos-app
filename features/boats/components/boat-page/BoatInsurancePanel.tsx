"use client";

import { formatInTimeZone } from "date-fns-tz";
import { updateBoat } from "@/features/boats/boat.actions";
import { saveBoatBookingSettingsAction } from "@/features/boats/boat-rates.actions";
import { insuranceState, type InsuranceState } from "@/features/boats/domain/boat-page";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { DatePicker } from "@/shared/components/ui/date-picker";
import { ImageUpload } from "@/shared/components/ui/image-upload";
import { Textarea } from "@/shared/components/ui/textarea";
import { localDate } from "@/shared/domain/local-time";
import type { ActionResponse } from "@/shared/lib/types/types";
import { EditRow, RowField } from "@/shared/components/EditRow";
import { BoatChip } from "../BoatChips";

const CHIP_TONE = { ok: "success", soon: "warning", ended: "danger" } as const;

/** One insurance field saved: the end date as a day on the boat's clock, the details, the policy. */
export type InsuranceSave = (
  boatId: string,
  patch: {
    insuranceExpiry?: string | null;
    insuranceInfo?: string | null;
    insuranceDocumentUrl?: string | null;
  }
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
 * that expires. `readOnly` (an admin's "Open as owner") shows it without
 * pencils; View the policy still opens.
 */
export function BoatInsurancePanel({
  boatId,
  timezone,
  expiry,
  details,
  document,
  now,
  save = staffSave,
  readOnly = false,
}: {
  boatId: string;
  timezone: string;
  expiry: Date | null;
  details: string | null;
  /** The uploaded policy; the row shows only when given (null = none yet). */
  document?: string | null;
  now: Date;
  save?: InsuranceSave;
  readOnly?: boolean;
}) {
  const state = insuranceState(expiry, now);
  return (
    <GlassPanel
      title="Insurance"
      aside={readOnly ? <span className="text-[13px] text-muted-foreground">Read-only</span> : null}
      rows
    >
      <div id="insurance" className="flex scroll-mt-4 flex-col">
        <EditRow
          readOnly={readOnly}
          label="Ends"
          value={
            state === "none" || !expiry ? (
              <span className="text-warning">Not set</span>
            ) : (
              <EndsChip state={state} expiry={expiry} timezone={timezone} now={now} />
            )
          }
          initial={expiry ? localDate(expiry, timezone) : ""}
          onSave={(day) => save(boatId, { insuranceExpiry: day || null })}
          edit={(draft, set) => (
            <RowField label="Last day it covers">
              <div className="flex flex-wrap items-center gap-2">
                <DatePicker value={draft || null} onChange={set} className="sm:w-56" />
                {/* A day picker can't be emptied, so taking the date off is its own button. */}
                {draft ? (
                  <Button type="button" variant="glass" size="pill-sm" onClick={() => set("")}>
                    No end date
                  </Button>
                ) : null}
              </div>
            </RowField>
          )}
        />
        <EditRow
          readOnly={readOnly}
          label="Policy"
          stacked
          value={
            details ? (
              <p className="line-clamp-3 whitespace-pre-line">{details}</p>
            ) : (
              <span className="text-muted-foreground">None yet</span>
            )
          }
          initial={details ?? ""}
          onSave={(text) => save(boatId, { insuranceInfo: text.trim() || null })}
          edit={(draft, set) => (
            <Textarea
              value={draft}
              onChange={(e) => set(e.target.value)}
              placeholder="Insurer, policy number, who to call"
            />
          )}
        />
        {document !== undefined ? (
          <EditRow
            readOnly={readOnly}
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
                  size="pill-sm"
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

/** "Wed, Oct 28", with the year when it isn't this year's; "Ended …" once it has. */
function EndsChip({
  state,
  expiry,
  timezone,
  now,
}: {
  state: Exclude<InsuranceState, "none">;
  expiry: Date;
  timezone: string;
  now: Date;
}) {
  const sameYear =
    formatInTimeZone(expiry, timezone, "yyyy") === formatInTimeZone(now, timezone, "yyyy");
  return (
    <BoatChip tone={CHIP_TONE[state]}>
      {state === "ended" ? "Ended " : ""}
      {formatInTimeZone(expiry, timezone, sameYear ? "EEE, MMM d" : "EEE, MMM d, yyyy")}
    </BoatChip>
  );
}
