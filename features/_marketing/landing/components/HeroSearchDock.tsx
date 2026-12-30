"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { NewSearchBar } from "@/shared/components/layouts/sub-components/SearchBar";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * Boatsetter-style docking search. Only the BAR is sticky — pulled up over
 * the hero's photo with a negative margin, pinned at `top: -1px` once scrolled, with
 * an IntersectionObserver (threshold 1; the -1px means a stuck bar is never
 * fully visible) flipping `docked`. Docked, a white bar with the logo
 * appears behind it and the pill shrinks to the bar's height; only the
 * pill's height and the fades animate, so nothing slides sideways. The
 * home navbar is non-sticky, so the docked bar takes its place.
 */
export default function HeroSearchDock() {
  const [docked, setDocked] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setDocked(entry.intersectionRatio < 1), {
      threshold: [1],
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Pull-up is PX, not vh: the dock's own height is px-sized, so a vh margin
  // desyncs under browser zoom (zooming out shrinks px content but not vh)
  // and the sections below climb up onto the hero. The bar itself takes 60px
  // (68px from sm) of the pull-up, and the home page's top margin on the
  // featured boats makes up the rest. That rest is also the room the hero's
  // row of popular places sits in, under the pill.
  return (
    <div ref={ref} className="sticky top-[-1px] z-40 -mt-[148px] sm:-mt-[180px]">
      {/* The white bar behind the docked search. */}
      <div
        aria-hidden
        className={cn(
          "absolute inset-0 border-b border-gray-200 bg-white",
          docked ? "opacity-100" : "pointer-events-none opacity-0"
        )}
      />

      <div
        className={cn(
          "relative mx-auto flex w-full items-center",
          docked ? "gap-3 px-4 py-2.5 sm:px-6 sm:py-2 lg:px-8" : "max-w-[46rem] px-4 sm:px-8"
        )}
      >
        {/* The logo, hard-left at navbar size, only while docked. */}
        <Link
          href="/"
          aria-label="Home"
          tabIndex={docked ? undefined : -1}
          className={cn(
            "hidden shrink-0 overflow-hidden rounded-full transition-opacity duration-200 hover:opacity-80 sm:block",
            docked ? "w-12 opacity-100" : "pointer-events-none w-0 opacity-0"
          )}
        >
          <Image
            src="/icons/transparent-logo.png"
            alt="Logo"
            width={48}
            height={48}
            className="rounded-full"
          />
        </Link>

        <div
          className={cn(
            "animate-fade-in-up min-w-0 flex-1 [animation-delay:400ms]",
            docked && "mx-auto max-w-3xl"
          )}
        >
          <NewSearchBar size={docked ? "bar" : "hero"} />
        </div>

        {/* A spacer as wide as the logo, so the docked search stays centred on the page. */}
        <div aria-hidden className={cn("hidden shrink-0 sm:block", docked ? "w-12" : "w-0")} />
      </div>
    </div>
  );
}
