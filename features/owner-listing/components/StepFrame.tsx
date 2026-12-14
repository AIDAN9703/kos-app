import type { ReactNode } from "react";
import { LISTING_STEPS, type ListingStepId } from "../listing.constants";
import type { ListingDraft } from "../listing.types";
import { FlowSync } from "./flow/FlowProvider";
import { flowStateFrom, type PreviewData } from "./flow/flow-state";

const DESCRIPTIONS: Record<ListingStepId, string> = {
  basics: "The essentials guests filter by. You can change them later.",
  location: "The marina or dock where guests board.",
  photos: "Listings with bright, wide photos of every side book far more often.",
  details: "A title and a description in your own words: what a day aboard feels like.",
  trips: "Set what you earn for each trip length you offer. KOS adds its fee on top for guests.",
  rules: "What guests agree to before they book.",
  documents: "Only the KOS team sees these. We check them before the boat goes live.",
  review: "Check everything once more, then send it to the KOS team.",
};

/** The banner over every step when the listing isn't a plain draft. */
function StatusBanner({ draft }: { draft: ListingDraft }) {
  if (draft.status === "CHANGES_REQUESTED") {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
        <p className="font-semibold">The KOS team asked for a few changes</p>
        {draft.reviewNote ? <p className="mt-1 whitespace-pre-line">{draft.reviewNote}</p> : null}
        <p className="mt-1">Make them, then send it again from the last step.</p>
      </div>
    );
  }
  if (draft.status === "IN_REVIEW") {
    return (
      <div className="rounded-xl bg-slate-100 px-4 py-3 text-sm leading-6 text-slate-700">
        <span className="font-semibold text-primary">With the KOS team.</span> They&apos;re setting
        it up to go live. Changes you save now are included.
      </div>
    );
  }
  if (draft.status === "APPROVED") {
    return (
      <div className="rounded-xl bg-success-soft px-4 py-3 text-sm leading-6 text-success">
        <span className="font-semibold">
          {draft.active ? "Live on kosyachts.com." : "On, but hidden."}
        </span>{" "}
        Changes you save show on your listing right away.
      </div>
    );
  }
  return null;
}

/**
 * One step's sheet inside the flow's frame (FlowShell): the step's number,
 * title and form. It also hands the saved listing to the frame, so the scene
 * and the preview card are right the moment the step opens.
 */
export function StepFrame({
  draft,
  step,
  start,
  children,
}: {
  /** Null on the very first step, before the listing exists. */
  draft: ListingDraft | null;
  step: ListingStepId;
  /** First-step answers carried in the URL (before the listing exists). */
  start?: Partial<PreviewData>;
  children: ReactNode;
}) {
  const index = LISTING_STEPS.findIndex((s) => s.id === step);
  const current = LISTING_STEPS[index];

  return (
    <>
      <FlowSync state={flowStateFrom(draft, start)} />
      <div className="animate-in rounded-3xl bg-white p-5 shadow-[0_20px_60px_-36px_rgba(15,30,45,0.4)] ring-1 ring-black/5 duration-500 fade-in slide-in-from-bottom-3 motion-reduce:animate-none sm:p-8">
        <div className="max-w-2xl">
          {draft ? (
            <div className="mb-6 [&:empty]:hidden">
              <StatusBanner draft={draft} />
            </div>
          ) : null}

          {/* Phones and tablets get the step number from the scene above. */}
          <p className="mb-2 hidden text-[11px] font-semibold tracking-[0.2em] text-gold-deep uppercase lg:block">
            Step {index + 1} of {LISTING_STEPS.length}
          </p>
          <h1 className="text-[1.75rem] leading-tight font-black tracking-tight text-primary sm:text-3xl">
            {current.title}
          </h1>
          <p className="mt-1.5 text-[15px] leading-7 text-slate-600">{DESCRIPTIONS[step]}</p>

          <div className="mt-6">{children}</div>
        </div>
      </div>
    </>
  );
}
