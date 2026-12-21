"use client";

import { updateCaptainDetailsAction } from "@/features/profiles/profiles.actions";
import type { CaptainDetailsInput } from "@/features/profiles/captain-details.validation";
import { centsToInput, inputToCents } from "@/features/trips/components/trip-page/money-input";
import { GlassPanel } from "@/shared/admin/components/glass";
import { EditRow, InfoRow, RowField } from "@/shared/components/EditRow";
import { DatePicker } from "@/shared/components/ui/date-picker";
import { Input } from "@/shared/components/ui/input";
import { MoneyInput } from "@/shared/components/ui/money-input";
import { Textarea } from "@/shared/components/ui/textarea";
import { localDayWords } from "@/shared/domain/when-words";
import { formatCents } from "@/shared/money/cents";
import type { ActionResponse } from "@/shared/lib/types/types";
import { cn } from "@/shared/lib/utils/general-utils";
import type { PersonCaptain } from "../people.types";

const STATUS_WORDS: Record<PersonCaptain["status"], string> = {
  ACTIVE: "Active",
  PENDING: "Pending: activate them from the ⋯ menu",
  INACTIVE: "Inactive: make them a captain again from the ⋯ menu",
  ON_LEAVE: "On leave: they can't be put on trips",
  SUSPENDED: "Suspended: they can't be put on trips",
};

function Muted({ children }: { children: React.ReactNode }) {
  return <span className="font-normal text-muted-foreground">{children}</span>;
}

/** A row's own check, before anything is sent: the field's message, as a failed save. */
const fail = (field: keyof CaptainDetailsInput, message: string): ActionResponse<null> => ({
  success: false,
  error: message,
  fieldErrors: { [field]: [message] },
});

/** The expiry and what it means for trips: missing and run-out licenses block assigning them. */
function ExpiryValue({ captain, now }: { captain: PersonCaptain; now: Date }) {
  if (!captain.licenseExpiry) {
    return <span className="text-warning">Not on file</span>;
  }
  const day = localDayWords(captain.licenseExpiry, now);
  if (captain.license === "expired") return <span className="text-destructive">Ran out {day}</span>;
  return <span className={cn(captain.license === "soon" && "text-warning")}>{day}</span>;
}

/**
 * A captain's details (schema review 4.1), each row edited in place with its
 * pencil: the license (type, number, the day it runs out), how many guests
 * they take, what KOS usually pays them for a trip (a new trip boat's
 * captain cost starts here) and staff notes. A captain with no expiry on
 * file, or one that has run out, can't be put on a trip; the panel says so
 * on its title row. Every admin edits them (user:update); the usual trip
 * pay is KOS's economics (`captain.tripCost`, TripCostRow).
 */
export function CaptainDetails({
  userId,
  captain,
  now,
}: {
  userId: string;
  captain: PersonCaptain;
  now: Date;
}) {
  const save = (patch: CaptainDetailsInput) => updateCaptainDetailsAction(userId, patch);
  const blocked =
    captain.status !== "ACTIVE" || captain.license === "missing" || captain.license === "expired";

  return (
    <GlassPanel
      title="Captain details"
      aside={
        blocked ? (
          <span className="text-[13px] font-medium text-warning">Can&apos;t be put on trips</span>
        ) : null
      }
      rows
    >
      {captain.status !== "ACTIVE" ? (
        <InfoRow
          label="Status"
          value={<span className="font-medium text-warning">{STATUS_WORDS[captain.status]}</span>}
        />
      ) : null}
      <EditRow
        label="License type"
        value={
          captain.licenseType ??
          (captain.uscg ? "USCG, type not on file" : <Muted>Not on file</Muted>)
        }
        initial={captain.licenseType ?? ""}
        onSave={(text) => save({ licenseType: text })}
        edit={(draft, set) => (
          <RowField label="As written on the license" htmlFor="captain-license-type">
            <Input
              id="captain-license-type"
              value={draft}
              onChange={(e) => set(e.target.value)}
              placeholder="USCG Master, OUPV (6-pack)"
              maxLength={120}
              autoFocus
            />
          </RowField>
        )}
      />
      <EditRow
        label="License number"
        value={
          captain.licenseNumber ? (
            <span className="tabular-nums">{captain.licenseNumber}</span>
          ) : (
            <Muted>Not on file</Muted>
          )
        }
        initial={captain.licenseNumber ?? ""}
        onSave={(text) => save({ licenseNumber: text })}
        edit={(draft, set) => (
          <RowField label="As written on the license" htmlFor="captain-license-number">
            <Input
              id="captain-license-number"
              value={draft}
              onChange={(e) => set(e.target.value)}
              maxLength={120}
              className="tabular-nums"
              autoFocus
            />
          </RowField>
        )}
      />
      <EditRow
        label="License runs out"
        editLabel="Edit license expiry"
        value={<ExpiryValue captain={captain} now={now} />}
        // "" while none is picked: EditRow keeps null for "not editing".
        initial={captain.licenseExpiry ?? ""}
        onSave={(day) =>
          day
            ? save({ licenseExpiry: day })
            : Promise.resolve(fail("licenseExpiry", "Pick the day the license runs out."))
        }
        edit={(draft, set) => (
          <RowField
            label="The last day it's good for"
            htmlFor="captain-license-expiry"
            hint="Trips on that day are fine; after it they can't captain."
          >
            <DatePicker
              id="captain-license-expiry"
              value={draft || null}
              onChange={set}
              placeholder="Pick the day"
            />
          </RowField>
        )}
      />
      <EditRow
        label="Guests"
        value={
          captain.maxPassengers === null ? (
            <Muted>No limit set</Muted>
          ) : (
            `Up to ${captain.maxPassengers}`
          )
        }
        initial={captain.maxPassengers === null ? "" : String(captain.maxPassengers)}
        onSave={(text) => {
          const clean = text.trim();
          if (clean === "") return save({ maxPassengers: null });
          if (!/^\d+$/.test(clean)) {
            return Promise.resolve(fail("maxPassengers", "Enter a whole number of guests."));
          }
          return save({ maxPassengers: Number(clean) });
        }}
        edit={(draft, set) => (
          <RowField
            label="The most guests they take, empty for no limit"
            htmlFor="captain-max-passengers"
            hint="A trip with more guests warns before they're put on it."
          >
            <Input
              id="captain-max-passengers"
              inputMode="numeric"
              value={draft}
              onChange={(e) => set(e.target.value)}
              className="max-w-32 tabular-nums"
              autoFocus
            />
          </RowField>
        )}
      />
      {captain.tripCost === "hidden" ? null : <TripCostRow captain={captain} save={save} />}
      <EditRow
        label="Notes"
        stacked
        value={
          captain.notes ? (
            <p className="whitespace-pre-line">{captain.notes}</p>
          ) : (
            <Muted>None. Only staff see these.</Muted>
          )
        }
        initial={captain.notes ?? ""}
        onSave={(text) => save({ adminNotes: text })}
        edit={(draft, set) => (
          <RowField
            label="What staff should know"
            htmlFor="captain-notes"
            hint="Only staff see these."
          >
            <Textarea
              id="captain-notes"
              rows={4}
              value={draft}
              onChange={(e) => set(e.target.value)}
              maxLength={2000}
              autoFocus
            />
          </RowField>
        )}
      />
    </GlassPanel>
  );
}

/**
 * What KOS usually pays a captain for a trip: KOS's economics, so it shows
 * only for a viewer with trip:view-economics, and changes only with
 * trip:edit too (the door refuses anyone else).
 */
function TripCostRow({
  captain,
  save,
}: {
  captain: PersonCaptain;
  save: (patch: CaptainDetailsInput) => Promise<ActionResponse<null>>;
}) {
  return (
    <EditRow
      label="Usual trip pay"
      editLabel="Edit usual trip pay"
      readOnly={captain.tripCost !== "edit"}
      value={
        captain.defaultTripCostCents === null ? (
          <Muted>Not set</Muted>
        ) : (
          <span className="tabular-nums">{formatCents(captain.defaultTripCostCents)}</span>
        )
      }
      initial={centsToInput(captain.defaultTripCostCents)}
      onSave={(text) => {
        // Empty clears it; anything else that isn't an amount is said on the row.
        const cents = inputToCents(text);
        if (cents === null && text.trim() !== "") {
          return Promise.resolve(fail("defaultTripCostCents", "Enter an amount, like 350."));
        }
        return save({ defaultTripCostCents: cents });
      }}
      edit={(draft, set) => (
        <RowField
          label="What KOS usually pays them for a trip"
          htmlFor="captain-trip-cost"
          hint="A boat's captain cost starts here when they're put on a trip."
        >
          <MoneyInput
            id="captain-trip-cost"
            value={draft}
            onChange={(e) => set(e.target.value)}
            className="max-w-40"
            autoFocus
          />
        </RowField>
      )}
    />
  );
}

/** A crew member's staff notes (crew_profile.admin_notes), shown when there are some. */
export function CrewNotes({ notes }: { notes: string }) {
  return (
    <GlassPanel
      title="Crew notes"
      aside={<span className="text-[13px] text-muted-foreground">Only staff see these</span>}
    >
      <p className="whitespace-pre-line text-sm text-foreground">{notes}</p>
    </GlassPanel>
  );
}
