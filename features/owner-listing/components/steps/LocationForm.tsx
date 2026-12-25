"use client";

import { useEffect, useState, type FormEvent } from "react";
import { PlacesAutocomplete } from "@/shared/components/ui/places-autocomplete";
import { Textarea } from "@/shared/components/ui/textarea";
import { pickableRegions, timezoneWords } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
import { regionAnswer } from "../../listing-progress";
import { ANOTHER_LOCATION, listingStepHref } from "../../listing.constants";
import type { ListingDraft } from "../../listing.types";
import { Field, fieldError } from "../fields";
import { StepFooter } from "../StepFooter";
import { useStepSave } from "../useStepSave";
import { usePreviewPatch } from "../flow/FlowProvider";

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
    locationCoordinates: draft.locationCoordinates,
    dockInfo: draft.dockInfo ?? "",
    parkingInfo: draft.parkingInfo ?? "",
    // Nothing is picked for the owner: "" until they choose, and the step won't save without it.
    region: regionAnswer(draft),
  });
  // Once KOS has turned the listing on, the region is the team's to change.
  const regionLocked = draft.status === "APPROVED";
  const set =
    (key: "dockInfo" | "parkingInfo" | "region") =>
    (e: React.ChangeEvent<HTMLTextAreaElement | HTMLSelectElement>) =>
      setValues((v) => ({ ...v, [key]: e.target.value }));

  const patch = usePreviewPatch();
  useEffect(() => patch({ locationLabel: values.locationLabel }), [values.locationLabel, patch]);

  const setPlaceText = (text: string) =>
    setValues((v) => ({ ...v, locationLabel: text, locationCoordinates: null }));

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const { region, ...location } = values;
    save({ ...location, regionId: region === ANOTHER_LOCATION ? null : region });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-7" noValidate>
      <Field
        label="Marina or dock"
        hint={
          values.locationCoordinates
            ? "Guests see this on your listing, with its place on the map."
            : "Guests see this on your listing. Pick it from the suggestions to put it on the map."
        }
        error={
          fieldError(fieldErrors, "locationLabel") ?? fieldError(fieldErrors, "locationCoordinates")
        }
      >
        <PlacesAutocomplete
          ariaLabel="Marina or dock"
          value={values.locationLabel}
          onPick={(place) =>
            setValues((v) => ({
              ...v,
              locationLabel: place.label,
              locationCoordinates: place.location,
            }))
          }
          // Typed text may be another place than the one picked before it, so its point goes. A
          // place just picked is saved by its name even before its point comes in.
          onEdit={setPlaceText}
          onChosen={setPlaceText}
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
        htmlFor="region"
        hint={
          regionLocked
            ? "To move the boat to another region, contact the KOS team."
            : values.region === ANOTHER_LOCATION
              ? "KOS doesn't run boats there yet. The team will be in touch."
              : "Where KOS runs the boat. Trip times are shown on its local clock."
        }
        error={fieldError(fieldErrors, "regionId")}
      >
        <select
          id="region"
          value={values.region}
          onChange={set("region")}
          disabled={regionLocked}
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
        >
          <option value="" disabled>
            Choose the region
          </option>
          {choices.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} ({timezoneWords(r.timezone)})
            </option>
          ))}
          <option value={ANOTHER_LOCATION}>Another location</option>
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
