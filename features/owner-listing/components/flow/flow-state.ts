import { missingForReview, percentComplete, stepProgress } from "../../listing-progress";
import type { ListingStepId } from "../../listing.constants";
import type { ListingDraft, ListingStatus, StepProgress } from "../../listing.types";

/**
 * What the listing flow's shared pieces (the voyage scene, the preview card)
 * read. Built on the server from the saved listing, then kept on the client:
 * forms patch the preview as the owner types, and each step's page hands in
 * the saved state again when it loads.
 */

/** The boat as guests will see it. Form strings, so a half-typed answer still shows. */
export interface PreviewData {
  category: string;
  make: string;
  model: string;
  yearBuilt: string;
  lengthFt: string;
  capacity: string;
  locationLabel: string;
  image: string | null;
  displayTitle: string;
  /** Cheapest priced trip. */
  fromPrice: { hours: number; price: number } | null;
}

/** How far along the saved listing is. */
export interface FlowProgress {
  /** Null on the very first step, before the listing exists. */
  boatId: string | null;
  status: ListingStatus | null;
  /** Which steps have what review needs; null before the listing exists. */
  done: StepProgress | null;
  percent: number;
  /** What still stops it from going to the KOS team. */
  missing: { step: ListingStepId; message: string }[];
}

export interface FlowState {
  preview: PreviewData;
  progress: FlowProgress;
}

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** The flow's state for a saved listing, or for the first step's answers before one exists. */
export function flowStateFrom(draft: ListingDraft | null, start?: Partial<PreviewData>): FlowState {
  // Listed prices; a Manager's view has none (rule 11.5).
  const priced = (draft?.trips ?? []).flatMap((t) =>
    t.price === null ? [] : [{ hours: t.hours, price: t.price }]
  );
  return {
    preview: {
      category: draft?.category ?? start?.category ?? "YACHT",
      make: text(draft?.make ?? start?.make),
      model: text(draft?.model ?? start?.model),
      yearBuilt: text(draft?.yearBuilt ?? start?.yearBuilt),
      lengthFt: text(draft?.lengthFt ?? start?.lengthFt),
      capacity: text(draft?.capacity ?? start?.capacity),
      locationLabel: text(draft?.locationLabel),
      image: draft?.images[0] ?? null,
      displayTitle: text(draft?.displayTitle),
      fromPrice: priced.length ? priced.reduce((a, b) => (b.price < a.price ? b : a)) : null,
    },
    progress: {
      boatId: draft?.id ?? null,
      status: draft?.status ?? null,
      done: draft ? stepProgress(draft) : null,
      percent: draft ? percentComplete(draft) : 0,
      missing: draft ? missingForReview(draft) : [],
    },
  };
}
