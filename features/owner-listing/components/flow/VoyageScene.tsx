"use client";

import Link from "next/link";
import { useEffect } from "react";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useTransform,
} from "framer-motion";
import { cn } from "@/shared/lib/utils/general-utils";
import { LISTING_STEPS, listingStepHref } from "../../listing.constants";
import { BoatSilhouette, boatKindFor, WATERLINE } from "./BoatSilhouette";
import { useFlow } from "./FlowProvider";
import styles from "./voyage.module.css";

/**
 * The strip under the header of the listing flow: the owner's own boat
 * making a passage from the first step to the last. Each step is a buoy on
 * the water (and the way to jump to it); the boat sails to the step being
 * worked on, creeps toward the next one as the page scrolls, and the day
 * runs from dawn to sunset along the way. On desktop it stays pinned, at
 * its full height, while the step scrolls beneath it.
 *
 * It stays mounted between steps, so the water never stops and the boat
 * glides rather than jumps.
 */

const LAST = LISTING_STEPS.length - 1;
/** Where the first and last buoys sit, as a percent of the scene's width. */
const FIRST_AT = 9;
const LAST_AT = 91;
const GAP = (LAST_AT - FIRST_AT) / LAST;
const waypoint = (index: number) => FIRST_AT + index * GAP;

/** The sun's path across the scene, as a percent of its width. */
const SUN_FROM = 20;
const SUN_TRAVEL = 58;

/** How far toward the next buoy a full scroll of the page carries the boat. */
const SCROLL_REACH = 0.5;
const PASSAGE = { duration: 1.9, ease: [0.45, 0, 0.15, 1] } as const;

/** The day's four skies, each strongest at its own point along the passage. */
const SKIES = [
  { at: 0, gradient: "linear-gradient(#35557a 0%, #c98f8a 58%, #f6d2a8 100%)" },
  { at: 1 / 3, gradient: "linear-gradient(#4f9bd0 0%, #9fd0ea 62%, #dff1f6 100%)" },
  { at: 2 / 3, gradient: "linear-gradient(#3f7fb5 0%, #9cc4d8 55%, #f4dfb4 100%)" },
  { at: 1, gradient: "linear-gradient(#22405d 0%, #b06a78 56%, #f5b97a 100%)" },
] as const;

/** A drawn boat grows a little with its length: 20 ft is the smallest, 110 ft the largest. */
function boatScale(lengthFt: string) {
  const length = Number(lengthFt);
  if (!Number.isFinite(length) || length <= 0) return 1;
  const share = Math.min(Math.max((length - 20) / 90, 0), 1);
  return 0.84 + share * 0.28;
}

/** A row of identical crests, two screens wide, so sliding it half its width loops cleanly. */
function crests(period: number, height: number) {
  let d = `M0 ${height}`;
  for (let x = 0; x < 2400; x += period)
    d += `q${period / 4} ${-height} ${period / 2} 0t${period / 2} 0`;
  return `${d}V12H0Z`;
}
const BACK_CRESTS = crests(160, 5);
const FRONT_CRESTS = crests(120, 4);

function Wave({
  path,
  className,
  drift,
  fill,
}: {
  path: string;
  className: string;
  drift: string;
  fill: string;
}) {
  return (
    <div aria-hidden className={cn("absolute inset-x-0 overflow-hidden", className)}>
      <svg
        viewBox="0 0 2400 12"
        preserveAspectRatio="none"
        className={cn("block h-full w-[200%] max-w-none", drift)}
      >
        <path d={path} fill={fill} />
      </svg>
    </div>
  );
}

function Cloud({ className, delay }: { className: string; delay: number }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 108 32"
      className={cn("absolute left-0 fill-white", styles.cloud, className)}
      style={{ animationDelay: `${delay}s` }}
    >
      <path d="M10 30q0-12 14-12 4-12 20-10 12-8 24 2 16-2 18 12 12 0 12 8Z" />
    </svg>
  );
}

/** A step's marker: gold with a pennant once the step is done. */
function Buoy({ done, finish }: { done: boolean; finish: boolean }) {
  const color = done ? "#d4c590" : "#ffffff";
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 24"
      className={cn("h-5 w-3.5 lg:h-6 lg:w-4", styles.buoy)}
      opacity={done ? 1 : 0.8}
    >
      <path d="M8 3v9" stroke={color} strokeWidth="1.4" />
      {done || finish ? <path d="M8.6 2.4 15 4.6 8.6 6.8Z" fill={color} /> : null}
      <circle cx="8" cy="2.6" r="1.7" fill={color} />
      <path d="M4.2 11h7.6L14 22H2Z" fill={color} />
      <path d="M3.3 15.5h9.4l.5 2.5H2.8Z" fill="#27445c" opacity=".55" />
    </svg>
  );
}

/** Gold signal flares over the water: the listing has gone to the KOS team. */
function Flares() {
  const bursts = [
    { left: "68%", top: "22%", delay: 0 },
    { left: "82%", top: "34%", delay: 0.28 },
    { left: "75%", top: "12%", delay: 0.55 },
  ];
  const rays = Array.from({ length: 12 }, (_, i) => (i / 12) * Math.PI * 2);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-[5]">
      {bursts.map((burst) => (
        <div key={burst.left} className="absolute" style={{ left: burst.left, top: burst.top }}>
          {rays.map((angle) => (
            <motion.span
              key={angle}
              className="absolute h-1.5 w-1.5 rounded-full bg-gold-glow shadow-[0_0_8px_2px_rgba(212,197,144,0.8)]"
              initial={{ x: 0, y: 0, opacity: 0, scale: 0.4 }}
              animate={{
                x: Math.cos(angle) * 46,
                y: Math.sin(angle) * 46 + 14,
                opacity: [0, 1, 1, 0],
                scale: [0.4, 1, 0.8, 0.2],
              }}
              transition={{ duration: 1.5, delay: burst.delay, ease: "easeOut" }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function VoyageScene() {
  const { step, stepIndex, preview, progress, sentCount } = useFlow();
  const reduceMotion = useReducedMotion();
  const current = LISTING_STEPS[stepIndex];
  const passage = stepIndex / LAST;

  // The boat's place: the buoy it has reached, plus what scrolling adds.
  // A fresh page load sails it in from the buoy before.
  const reached = useMotionValue(stepIndex === 0 ? -8 : waypoint(stepIndex - 1));
  const scrollRoom = useMotionValue(0);
  const pitch = useMotionValue(0);
  const { scrollYProgress } = useScroll();
  const left = useTransform(
    [reached, scrollYProgress, scrollRoom],
    ([at, scrolled, room]: number[]) => `${at + (scrolled || 0) * room}%`
  );

  useEffect(() => {
    const target = waypoint(stepIndex);
    scrollRoom.set(reduceMotion || stepIndex === LAST ? 0 : GAP * SCROLL_REACH);
    if (reduceMotion) {
      reached.set(target);
      return;
    }
    // Bow up while under way, level again on arrival.
    const sail = animate(reached, target, PASSAGE);
    const lift = animate(pitch, [pitch.get(), -3.2, -3.2, 0], {
      duration: PASSAGE.duration,
      times: [0, 0.18, 0.8, 1],
      ease: "easeInOut",
    });
    return () => {
      sail.stop();
      lift.stop();
    };
  }, [stepIndex, reduceMotion, reached, scrollRoom, pitch]);

  const kind = boatKindFor(preview.category);

  return (
    <section
      aria-label="Listing progress"
      className="relative z-20 h-[var(--scene-h)] overflow-hidden bg-[#35557a] shadow-[0_14px_30px_-22px_rgba(15,30,45,0.7)] lg:sticky lg:top-(--flow-header)"
    >
      {/* Sky: each layer fades in as the passage nears its hour. */}
      {SKIES.map((sky) => (
        <div
          key={sky.at}
          aria-hidden
          className="absolute inset-0 transition-opacity duration-[1900ms] ease-in-out"
          style={{
            backgroundImage: sky.gradient,
            opacity: Math.max(0, 1 - Math.abs(passage - sky.at) * 3),
          }}
        />
      ))}

      {/* The sun crosses the sky with the boat: rising at the first step, setting at the last. */}
      <div
        aria-hidden
        className="absolute h-6 w-6 -translate-x-1/2 rounded-full bg-[radial-gradient(circle,#fff8e2_0%,#ffe3a1_55%,#ffd27a_100%)] shadow-[0_0_36px_12px_rgba(255,220,150,0.45)] transition-[left,bottom] duration-[1900ms] ease-in-out lg:h-7 lg:w-7"
        style={{
          left: `${SUN_FROM + passage * SUN_TRAVEL}%`,
          bottom: `calc(var(--water) + ${0.1 + 0.42 * Math.sin(Math.PI * (0.06 + 0.88 * passage))} * (var(--scene-h) - var(--water)))`,
        }}
      />

      <Cloud className="top-[10%] h-3.5 opacity-70 lg:h-4" delay={-20} />
      <Cloud className="top-[26%] h-3 opacity-50" delay={-75} />
      <Cloud className="top-[5%] hidden h-3.5 opacity-40 lg:block" delay={-104} />

      {/* Where the passage ends: a city on the horizon. */}
      <svg
        aria-hidden
        viewBox="0 0 300 60"
        className="absolute right-[9%] bottom-[calc(var(--water)+2px)] w-24 fill-[#1f3a52] opacity-30 md:w-32 lg:w-40"
      >
        <path d="M0 60V50h14v-9h7v9h5V34h9v16h6V22h8v28h7V40h9v10h5V28h7v-9h3V6h3v13h3v9h7v22h6V36h9v14h7V44h10v6h6V31h8v19h8v-8h11v8h9v-5h12v5h62v10Z" />
      </svg>

      <Wave
        path={BACK_CRESTS}
        drift={styles.waveBack}
        fill="#5b9db6"
        className="bottom-[calc(var(--water)-1px)] z-[1] h-3 opacity-80"
      />

      {/* The boat: the owner's type and length, riding on the step it has reached. */}
      <motion.div
        aria-hidden
        className="absolute bottom-[calc(var(--water)-var(--boat-w)*0.067)] z-[2] w-[var(--boat-w)] -translate-x-1/2"
        style={{ left }}
      >
        <div className={styles.bob}>
          <motion.div
            style={{ rotate: pitch, originX: 0.5, originY: WATERLINE }}
            initial={false}
            animate={{ scale: boatScale(preview.lengthFt) }}
            transition={{ type: "spring", stiffness: 140, damping: 16 }}
          >
            <div
              key={kind}
              className="animate-in duration-500 fade-in slide-in-from-bottom-2 motion-reduce:animate-none"
            >
              <BoatSilhouette kind={kind} />
            </div>
            {/* The wake at the stern. */}
            <span
              className={cn(
                "absolute top-[80%] right-[94%] h-[7%] w-[46%] rounded-full bg-linear-to-l from-white/90 to-transparent blur-[1px]",
                styles.foam
              )}
            />
          </motion.div>
        </div>
      </motion.div>

      {/* The water, in front of the hull so the boat sits in it rather than on it. */}
      <Wave
        path={FRONT_CRESTS}
        drift={styles.waveFront}
        fill="#2f6f8a"
        className="bottom-[calc(var(--water)-7px)] z-[3] h-3"
      />
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 z-[3] h-[calc(var(--water)-4px)] bg-linear-to-b from-[#2f6f8a] to-primary"
      />
      {/* The sun on the water. */}
      <div
        aria-hidden
        className="absolute bottom-0 z-[3] h-[var(--water)] w-28 -translate-x-1/2 bg-[radial-gradient(ellipse_at_top,rgba(255,221,150,0.5),transparent_70%)] transition-[left] duration-[1900ms] ease-in-out"
        style={{ left: `${SUN_FROM + passage * SUN_TRAVEL}%` }}
      />

      {/* The steps: a buoy each, and its name on the water (desktop). */}
      <nav aria-label="Listing steps" className="absolute inset-0 z-[4]">
        <ol>
          {LISTING_STEPS.map((s, i) => {
            const isCurrent = s.id === step;
            const isDone = s.id !== "review" && Boolean(progress.done?.[s.id]);
            const content = (
              <>
                <span
                  className={cn(
                    "transition-[opacity,translate] duration-300 group-hover:-translate-y-0.5",
                    // The boat stands in for the buoy it has reached.
                    isCurrent && "opacity-0"
                  )}
                >
                  <Buoy done={isDone} finish={i === LAST} />
                </span>
                <span
                  className={cn(
                    "mt-auto hidden pb-2 text-[10.5px] tracking-[0.08em] whitespace-nowrap uppercase transition-colors lg:block",
                    isCurrent
                      ? "font-bold text-white"
                      : "font-semibold text-white/60 group-hover:text-white"
                  )}
                >
                  {s.label}
                </span>
                <span className="sr-only lg:hidden">{s.label}</span>
                {isDone ? <span className="sr-only">(done)</span> : null}
              </>
            );
            const className =
              "group flex h-full flex-col items-center rounded-md px-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
            return (
              <li
                key={s.id}
                className="absolute bottom-0 h-[calc(var(--water)+12px)] -translate-x-1/2 lg:h-[calc(var(--water)+14px)]"
                style={{ left: `${waypoint(i)}%` }}
              >
                {progress.boatId ? (
                  <Link
                    href={listingStepHref(progress.boatId, s.id)}
                    aria-current={isCurrent ? "step" : undefined}
                    title={s.label}
                    className={className}
                  >
                    {content}
                  </Link>
                ) : (
                  <span className={className}>{content}</span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Phones and tablets have no room for eight names: one line on the water says where the owner is. */}
      <p className="pointer-events-none absolute inset-x-0 bottom-1.5 z-[4] text-center text-[11px] font-semibold tracking-wide text-white/90 lg:hidden">
        Step {stepIndex + 1} of {LISTING_STEPS.length} · {current.label}
      </p>

      {sentCount > 0 && !reduceMotion ? <Flares key={sentCount} /> : null}
    </section>
  );
}
