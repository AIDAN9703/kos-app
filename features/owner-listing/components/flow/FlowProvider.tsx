"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { isListingStep, LISTING_STEPS, type ListingStepId } from "../../listing.constants";
import type { FlowProgress, FlowState, PreviewData } from "./flow-state";

type PatchPreview = (patch: Partial<PreviewData>) => void;

interface FlowContextValue {
  step: ListingStepId;
  /** The step's place in the flow, from 0. */
  stepIndex: number;
  preview: PreviewData;
  progress: FlowProgress;
  /** Goes up by one each time the listing is sent to the KOS team from this page. */
  sentCount: number;
  patchPreview: PatchPreview;
  sync: (state: FlowState) => void;
}

const FlowContext = createContext<FlowContextValue | null>(null);

/**
 * Holds the flow's shared state above the steps, so the scene and the
 * preview card stay mounted (and keep moving) while the owner goes from one
 * step to the next.
 */
export function FlowProvider({
  initial,
  step: fixedStep,
  children,
}: {
  initial: FlowState;
  /** Set where the step isn't the URL's last segment (the start page). */
  step?: ListingStepId;
  children: ReactNode;
}) {
  const segment = useSelectedLayoutSegment();
  const step = fixedStep ?? (segment && isListingStep(segment) ? segment : "basics");
  const [state, setState] = useState(initial);
  const [sentCount, setSentCount] = useState(0);

  const patchPreview = useCallback<PatchPreview>(
    (patch) => setState((s) => ({ ...s, preview: { ...s.preview, ...patch } })),
    []
  );

  const lastStatus = useRef(initial.progress.status);
  const sync = useCallback((next: FlowState) => {
    const wasOpen = lastStatus.current === "DRAFT" || lastStatus.current === "CHANGES_REQUESTED";
    if (wasOpen && next.progress.status === "IN_REVIEW") setSentCount((n) => n + 1);
    lastStatus.current = next.progress.status;
    setState(next);
  }, []);

  const value = useMemo<FlowContextValue>(
    () => ({
      step,
      stepIndex: LISTING_STEPS.findIndex((s) => s.id === step),
      preview: state.preview,
      progress: state.progress,
      sentCount,
      patchPreview,
      sync,
    }),
    [step, state, sentCount, patchPreview, sync]
  );

  return <FlowContext.Provider value={value}>{children}</FlowContext.Provider>;
}

export function useFlow(): FlowContextValue {
  const flow = useContext(FlowContext);
  if (!flow) throw new Error("useFlow must be used inside the listing flow");
  return flow;
}

const noop: PatchPreview = () => {};

/** For forms: update the preview (a no-op outside the flow, e.g. the owner portal's editor). */
export function usePreviewPatch(): PatchPreview {
  return useContext(FlowContext)?.patchPreview ?? noop;
}

/** Rendered by each step's page: hands the freshly saved listing to the flow. */
export function FlowSync({ state }: { state: FlowState }) {
  const sync = useContext(FlowContext)?.sync;
  useEffect(() => sync?.(state), [sync, state]);
  return null;
}
