import type { ReactNode } from "react";
import type { ListingStepId } from "../../listing.constants";
import { FlowProvider } from "./FlowProvider";
import type { FlowState } from "./flow-state";
import { PreviewCard } from "./PreviewCard";
import { VoyageScene } from "./VoyageScene";
import styles from "./voyage.module.css";

/** A chart's compass rose, faint in the corner of the page. */
function CompassRose() {
  const points = Array.from({ length: 16 }, (_, i) => i * 22.5);
  return (
    <svg
      aria-hidden
      viewBox="-110 -110 220 220"
      className="pointer-events-none fixed -bottom-24 -left-24 hidden h-[26rem] w-[26rem] text-primary opacity-[0.07] xl:block"
      fill="none"
      stroke="currentColor"
    >
      <circle r="104" strokeWidth="1" />
      <circle r="96" strokeWidth="0.5" strokeDasharray="1 5" />
      <circle r="62" strokeWidth="0.75" />
      {points.map((deg) => (
        <path
          key={deg}
          transform={`rotate(${deg})`}
          // Long points on the four winds, shorter ones between.
          d={deg % 90 === 0 ? "M0-92 9 0H-9Z" : deg % 45 === 0 ? "M0-70 6 0H-6Z" : "M0-104V-96"}
          fill={deg % 45 === 0 ? "currentColor" : "none"}
          fillOpacity={deg % 90 === 0 ? 1 : 0.5}
          strokeWidth="0.75"
        />
      ))}
    </svg>
  );
}

/**
 * The frame every step of the listing flow sits in: the voyage scene across
 * the top, the step on the left and the preview card on the right. It lives
 * above the steps, so the scene and the card carry on from one step to the
 * next instead of starting over.
 */
export function FlowShell({
  initial,
  step,
  children,
}: {
  initial: FlowState;
  /** Set where the step isn't the URL's last segment (the start page). */
  step?: ListingStepId;
  children: ReactNode;
}) {
  return (
    <FlowProvider initial={initial} step={step}>
      <div className={styles.flow}>
        <VoyageScene />
        <CompassRose />
        <div className="relative mx-auto grid w-full max-w-[1180px] gap-10 px-4 py-5 sm:px-8 sm:py-7 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px] xl:gap-14">
          <div className="min-w-0">{children}</div>
          <aside className="hidden lg:block">
            <div className="sticky top-[calc(var(--flow-header)+var(--scene-h)+1.75rem)]">
              <PreviewCard />
            </div>
          </aside>
        </div>
      </div>
    </FlowProvider>
  );
}
