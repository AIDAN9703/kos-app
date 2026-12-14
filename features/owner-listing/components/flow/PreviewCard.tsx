"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "framer-motion";
import { Check, ImageIcon, MapPin } from "lucide-react";
import { shownCatalogName } from "@/features/boat-catalog/boat-catalog.keys";
import { cn, formatCurrency } from "@/shared/lib/utils/general-utils";
import {
  defaultListingName,
  LISTING_BOAT_TYPES,
  LISTING_STEPS,
  listingStepHref,
} from "../../listing.constants";
import { RollingNumber } from "../RollingNumber";
import { useFlow } from "./FlowProvider";
import styles from "./voyage.module.css";

/**
 * The card beside the flow. One side is the boat as guests will see it,
 * filling in as the owner types; the other is what the listing still needs
 * before it can go to the KOS team. It floats, leans toward the pointer, and
 * turns over between the two.
 */

type Side = "guests" | "todo";

const SPRING = { stiffness: 170, damping: 18, mass: 0.6 };
const face =
  "col-start-1 row-start-1 overflow-hidden rounded-2xl bg-white shadow-[0_24px_60px_-28px_rgba(15,30,45,0.5)] ring-1 ring-black/5 backface-hidden";

/** How guests see the boat. */
function GuestFace() {
  const { preview: d } = useFlow();
  const type = LISTING_BOAT_TYPES.find((t) => t.value === d.category)?.label;
  const autoTitle = defaultListingName({
    ...d,
    make: shownCatalogName(d.make),
    model: shownCatalogName(d.model),
  });
  const meta = [
    type,
    d.lengthFt ? `${d.lengthFt} ft` : null,
    d.capacity ? `${d.capacity} guests` : null,
  ].filter(Boolean);

  return (
    <>
      {/* Grows past 4:3 when the checklist on the other side is the taller one. */}
      <div className="relative aspect-[4/3] w-full flex-1 bg-[linear-gradient(135deg,#27445c,#3f6b86)]">
        {d.image ? (
          <Image src={d.image} alt="" fill sizes="320px" className="object-cover" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-white/70">
            <ImageIcon className="h-7 w-7" aria-hidden />
            <span className="text-xs font-medium">Your cover photo</span>
          </div>
        )}
      </div>
      <div className="p-4">
        <p className="line-clamp-2 text-[15px] leading-snug font-semibold text-primary">
          {d.displayTitle || autoTitle || "Your boat"}
        </p>
        {meta.length > 0 ? <p className="mt-1 text-sm text-slate-500">{meta.join(" · ")}</p> : null}
        <p className="mt-1 flex items-center gap-1 text-sm text-slate-500">
          <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="truncate">{d.locationLabel || "Marina or dock"}</span>
        </p>
        <div className="mt-4 border-t border-gray-100 pt-3 text-sm text-slate-600">
          {d.fromPrice ? (
            <>
              from{" "}
              <RollingNumber
                value={d.fromPrice.price}
                format={formatCurrency}
                className="text-base font-bold text-primary tabular-nums"
              />{" "}
              / {d.fromPrice.hours} hr
            </>
          ) : (
            <span className="text-slate-400">Prices show here</span>
          )}
        </div>
      </div>
    </>
  );
}

/** What review still needs, step by step. */
function TodoFace() {
  const { progress } = useFlow();
  const steps = LISTING_STEPS.filter((s) => s.id !== "review");
  const left = progress.missing.length;
  // The ring's circumference, for a radius of 15.
  const ring = 2 * Math.PI * 15;

  return (
    <div className="flex h-full flex-col p-4">
      <div className="flex items-center gap-3">
        <svg viewBox="0 0 36 36" className="h-11 w-11 -rotate-90" aria-hidden>
          <circle
            cx="18"
            cy="18"
            r="15"
            fill="none"
            strokeWidth="3.5"
            className="stroke-slate-100"
          />
          <circle
            cx="18"
            cy="18"
            r="15"
            fill="none"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={ring}
            strokeDashoffset={ring * (1 - progress.percent / 100)}
            className="stroke-gold-accent transition-[stroke-dashoffset] duration-700"
          />
        </svg>
        <div>
          <p className="text-lg leading-tight font-black text-primary tabular-nums">
            {progress.percent}% ready
          </p>
          <p className="text-xs text-slate-500">
            {!progress.boatId
              ? "Starts once the first step is saved."
              : left === 0
                ? "Everything's in. Send it from the last step."
                : `${left} thing${left === 1 ? "" : "s"} left before it can be sent.`}
          </p>
        </div>
      </div>

      <ol className="mt-3 flex-1 divide-y divide-gray-100 border-t border-gray-100">
        {steps.map((s) => {
          const done = Boolean(progress.done?.[s.id]);
          const missing = progress.missing.find((m) => m.step === s.id)?.message;
          const row = (
            <>
              <span
                className={cn(
                  "mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full",
                  done ? "bg-primary text-white" : "border border-slate-300"
                )}
              >
                {done ? <Check className="h-3 w-3" strokeWidth={3} aria-hidden /> : null}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-primary">{s.label}</span>
                {missing ? (
                  <span className="block text-xs leading-5 text-amber-700">{missing}</span>
                ) : null}
              </span>
            </>
          );
          return (
            <li key={s.id}>
              {progress.boatId ? (
                <Link
                  href={listingStepHref(progress.boatId, s.id)}
                  className="-mx-2 flex gap-2.5 rounded-lg px-2 py-2 transition-colors hover:bg-cream"
                >
                  {row}
                </Link>
              ) : (
                <span className="flex gap-2.5 py-2">{row}</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function PreviewCard() {
  const { progress } = useFlow();
  const [side, setSide] = useState<Side>("guests");
  const reduceMotion = useReducedMotion();

  // Where the pointer is over the card, from -0.5 to 0.5 on each axis.
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);
  const rotateX = useSpring(useTransform(pointerY, [-0.5, 0.5], [7, -7]), SPRING);
  const rotateY = useSpring(useTransform(pointerX, [-0.5, 0.5], [-9, 9]), SPRING);
  const glareX = useTransform(pointerX, [-0.5, 0.5], [0, 100]);
  const glareY = useTransform(pointerY, [-0.5, 0.5], [0, 100]);
  const glare = useMotionTemplate`radial-gradient(circle at ${glareX}% ${glareY}%, rgba(255,255,255,0.45), transparent 55%)`;
  const glareOpacity = useSpring(0, SPRING);

  function lean(e: React.PointerEvent<HTMLDivElement>) {
    if (reduceMotion || e.pointerType !== "mouse") return;
    const box = e.currentTarget.getBoundingClientRect();
    pointerX.set((e.clientX - box.left) / box.width - 0.5);
    pointerY.set((e.clientY - box.top) / box.height - 0.5);
    glareOpacity.set(1);
  }
  function settle() {
    pointerX.set(0);
    pointerY.set(0);
    glareOpacity.set(0);
  }

  const tabs: { id: Side; label: string; count?: number }[] = [
    { id: "guests", label: "Guest view" },
    { id: "todo", label: "What's left", count: progress.missing.length || undefined },
  ];

  return (
    <div>
      <div className="flex rounded-full bg-primary/[0.07] p-1" role="group" aria-label="Card side">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={side === tab.id}
            onClick={() => setSide(tab.id)}
            className={cn(
              "flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full text-[13px] font-semibold transition-colors",
              side === tab.id
                ? "bg-white text-primary shadow-sm"
                : "text-slate-500 hover:text-primary"
            )}
          >
            {tab.label}
            {tab.count ? (
              <span className="rounded-full bg-gold-soft px-1.5 text-[11px] leading-[18px] text-gold-deep tabular-nums">
                {tab.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <div className={cn("mt-5", styles.float)}>
        <motion.div
          className="perspective-[1100px]"
          onPointerMove={lean}
          onPointerLeave={settle}
          style={{ rotateX, rotateY, transformPerspective: 1100 }}
        >
          <motion.div
            className="grid transform-3d"
            initial={false}
            animate={{ rotateY: side === "todo" ? 180 : 0 }}
            transition={
              reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 90, damping: 15 }
            }
          >
            <div className={cn(face, "relative flex flex-col")} inert={side !== "guests"}>
              <GuestFace />
              {/* Light catching the card as it leans. */}
              <motion.div
                aria-hidden
                className="pointer-events-none absolute inset-0 mix-blend-soft-light"
                style={{ backgroundImage: glare, opacity: glareOpacity }}
              />
            </div>
            <div className={cn(face, "rotate-y-180")} inert={side !== "todo"}>
              <TodoFace />
            </div>
          </motion.div>
        </motion.div>
      </div>
      {/* The card's shadow on the water below it. */}
      <div
        aria-hidden
        className={cn(
          "mx-auto mt-4 h-3 w-3/4 rounded-[50%] bg-primary/25 blur-md",
          styles.floatShadow
        )}
      />

      <p className="mt-3 text-center text-xs leading-5 text-slate-500">
        {side === "guests"
          ? "Fills in as you go. Nothing is public until KOS approves it."
          : "Pick a step to jump straight to it."}
      </p>
    </div>
  );
}
