"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { pickableRegions } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
import { LISTING_REGION_WORDS, listingStepHref } from "../../listing.constants";
import type { ListingDraft } from "../../listing.types";
import { Field, fieldError } from "../fields";
import { StepFooter } from "../StepFooter";
import { useStepSave } from "../useStepSave";
import { usePreviewPatch } from "../preview/ListingPreview";

export function LocationForm({
  draft,
  advance,
  regions,
}: {
  draft: ListingDraft;
  advance: boolean;
  /** The region list: the active ones are offered, and the boat's own even when it's off. */
  regions: RegionChoice[];
}) {
  const { save, pending, fieldErrors, formError } = useStepSave(draft.id, "location", advance);
  const choices = pickableRegions(regions, draft.regionId);
  const [values, setValues] = useState({
    locationLabel: draft.locationLabel ?? "",
    dockInfo: draft.dockInfo ?? "",
    parkingInfo: draft.parkingInfo ?? "",
    // Most boats leave from Miami; "Somewhere else" stays a choice.
    regionId:
      draft.regionId ?? (draft.locationLabel || !choices.some((r) => r.id === "miami") ? "" : "miami"),
  });
  // Once KOS has turned the listing on, the region is the team's to change.
  const regionLocked = draft.status === "APPROVED";
  const set =
    (key: keyof typeof values) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setValues((v) => ({ ...v, [key]: e.target.value }));

  const patch = usePreviewPatch();
  useEffect(() => patch({ locationLabel: values.locationLabel }), [values.locationLabel, patch]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    save({ ...values, regionId: values.regionId || null });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-7" noValidate>
      <Field
        label="Marina or dock"
        htmlFor="locationLabel"
        hint="Guests see this on your listing."
        error={fieldError(fieldErrors, "locationLabel")}
      >
        <Input
          id="locationLabel"
          value={values.locationLabel}
          onChange={set("locationLabel")}
          placeholder="Miami Beach Marina, Miami Beach, FL"
        />
      </Field>
      <Field
        label="Boarding details"
        htmlFor="dockInfo"
        optional
        hint="Slip number, gate code, where to meet. Sent to guests once they've booked."
        error={fieldError(fieldErrors, "dockInfo")}
      >
        <Textarea
          id="dockInfo"
          rows={3}
          value={values.dockInfo}
          onChange={set("dockInfo")}
          placeholder="Slip C-14. Meet at the dockmaster's office."
        />
      </Field>
      <Field
        label="Parking"
        htmlFor="parkingInfo"
        optional
        error={fieldError(fieldErrors, "parkingInfo")}
      >
        <Textarea
          id="parkingInfo"
          rows={2}
          value={values.parkingInfo}
          onChange={set("parkingInfo")}
          placeholder="Paid garage across the street, about $20 for the day."
        />
      </Field>
      <Field
        label="Region"
        htmlFor="regionId"
        hint={
          regionLocked
            ? "To move the boat to another region, contact the KOS team."
            : "Where KOS runs the boat. Trip times are shown on its local clock."
        }
        error={fieldError(fieldErrors, "regionId")}
      >
        <select
          id="regionId"
          value={values.regionId}
          onChange={set("regionId")}
          disabled={regionLocked}
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
        >
          {choices.map((r) => (
            <option key={r.id} value={r.id}>
              {LISTING_REGION_WORDS[r.id].label} ({LISTING_REGION_WORDS[r.id].hint})
            </option>
          ))}
          <option value="">Somewhere else (the team will be in touch)</option>
        </select>
      </Field>
      <StepFooter
        backHref={listingStepHref(draft.id, "basics")}
        pending={pending}
        label={advance ? "Save and continue" : "Save changes"}
        error={formError}
      />
    </form>
  );
}
