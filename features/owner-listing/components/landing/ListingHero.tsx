"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Info } from "lucide-react";
import { Input } from "@/shared/components/ui/input";
import { cn, formatCurrency } from "@/shared/lib/utils/general-utils";
import {
  MakePicker,
  ModelPicker,
  modelForMake,
} from "@/features/boat-catalog/components/CatalogPicker";
import type { CatalogMake } from "@/features/boat-catalog/boat-catalog.types";
import type { BasicsValues } from "../../basics-values";
import { estimateEarnings, estimateGroupFor, type ComparableBoat } from "../../estimate";
import { BUILD_YEARS, LISTING_BOAT_TYPES } from "../../listing.constants";
import { basicsSchema } from "../../listing.validation";
import { RollingNumber } from "../RollingNumber";
import { CLOSING_CTA_ID, goldButton } from "./landing.constants";

/** The estimate assumes this many 4-hour trips a month (Boatsetter assumes eight 8-hour ones). */
const TRIPS_PER_MONTH = 8;

/** Shortest boat the estimate will price. */
const MIN_ESTIMATE_LENGTH_FT = 12;

const EMPTY: BasicsValues = {
  category: "YACHT",
  make: "",
  model: "",
  yearBuilt: "",
  lengthFt: "",
  capacity: "",
};

const fieldClass =
  "h-12 rounded-xl border-gray-200 bg-white text-[15px] text-slate-900 placeholder:text-slate-400";

/** Each piece of the opener rises in, one after the other. */
const rise =
  "animate-in fade-in slide-in-from-bottom-6 fill-mode-both duration-700 ease-out motion-reduce:animate-none";

function Labeled({
  label,
  children,
  error,
}: {
  label: string;
  children: React.ReactNode;
  error?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold tracking-wide text-slate-500">
        {label}
      </span>
      {children}
      {error ? <span className="mt-1 block text-xs text-destructive">{error}</span> : null}
    </label>
  );
}

/**
 * True once the estimate card has scrolled away, until the closing call to
 * action comes on screen: the stretch where the bottom bar stands in for it.
 */
function useBarVisible(card: React.RefObject<HTMLElement | null>) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const cardEl = card.current;
    const closing = document.getElementById(CLOSING_CTA_ID);
    if (!cardEl) return;
    let cardPassed = false;
    let closingReached = false;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === cardEl) {
          cardPassed = !entry.isIntersecting && entry.boundingClientRect.bottom < 0;
        } else {
          closingReached = entry.isIntersecting || entry.boundingClientRect.top < 0;
        }
      }
      setVisible(cardPassed && !closingReached);
    });
    observer.observe(cardEl);
    if (closing) observer.observe(closing);
    return () => observer.disconnect();
  }, [card]);

  return visible;
}

/**
 * The page opener: a full-bleed photo, the pitch, and a card that is the
 * listing's first step. Its answers price the boat live and carry straight
 * into the flow, so the owner never types them twice.
 */
export function ListingHero({
  boats,
  catalog,
}: {
  boats: ComparableBoat[];
  catalog: CatalogMake[];
}) {
  const router = useRouter();
  const card = useRef<HTMLFormElement>(null);
  const showBar = useBarVisible(card);
  const tooltipId = useId();
  const [errors, setErrors] = useState<Partial<Record<keyof BasicsValues, string[]>>>({});
  const [values, setValues] = useState(EMPTY);

  /** Sets fields, and clears the errors they were showing. */
  function change(patch: Partial<BasicsValues>) {
    setValues((v) => ({ ...v, ...patch }));
    setErrors((e) => {
      const next = { ...e };
      for (const key of Object.keys(patch) as (keyof BasicsValues)[]) delete next[key];
      return next;
    });
  }
  const set =
    (key: keyof BasicsValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      change({ [key]: e.target.value });
  const err = (key: keyof BasicsValues) => errors[key]?.[0];

  const length = Number(values.lengthFt);
  const longEnough = length >= MIN_ESTIMATE_LENGTH_FT;
  const estimate = useMemo(
    () =>
      longEnough
        ? estimateEarnings(boats, {
            group: estimateGroupFor(values.category),
            lengthFt: length,
            hours: 4,
            tripsPerMonth: TRIPS_PER_MONTH,
          })
        : null,
    [boats, values.category, length, longEnough]
  );
  // The middle of the range, to the nearest $50.
  const monthly = estimate
    ? Math.round((estimate.monthlyLow + estimate.monthlyHigh) / 2 / 50) * 50
    : null;

  function start(e: FormEvent) {
    e.preventDefault();
    const check = basicsSchema.safeParse(values);
    if (!check.success) {
      setErrors(check.error.flatten().fieldErrors);
      return;
    }
    // Signed in: the listing is created there. Not yet: the account step opens there.
    router.push(`/list-your-boat/start?${new URLSearchParams({ ...values, resume: "1" })}`);
  }

  function backToCard() {
    card.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    card.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }

  return (
    <>
      <section className="relative isolate overflow-hidden bg-primary">
        {/* Photo: Andry Roby on Unsplash. On desktop the frame runs wide to the
            left, which slides the yacht into the gap between the pitch and the card. */}
        <div className="absolute inset-y-0 right-0 left-0 -z-20 lg:-left-[12%]">
          <Image
            src="/images/list-your-boat-hero.jpg"
            alt=""
            fill
            priority
            sizes="(min-width: 1024px) 112vw, 100vw"
            className="object-cover object-[50%_57%]"
          />
          {/* Stacked on phones, the pitch sits over the sky: shade it so white text reads. */}
          <div
            aria-hidden
            className="absolute inset-x-0 top-0 h-1/2 bg-linear-to-b from-[#0b2a3f]/60 to-transparent lg:hidden"
          />
        </div>

        <div className="mx-auto grid w-full max-w-[1200px] items-center gap-10 px-4 py-14 sm:px-8 sm:py-20 lg:min-h-[660px] lg:grid-cols-12 lg:gap-12 lg:py-24">
          <div className="text-white [text-shadow:0_2px_18px_rgba(0,20,35,0.55),0_1px_3px_rgba(0,20,35,0.45)] lg:col-span-6">
            <h1
              className={cn(
                rise,
                "text-[2.6rem] leading-[1.04] font-black tracking-tight sm:text-6xl"
              )}
            >
              Put your boat <br className="hidden sm:block" />
              to work.
            </h1>
            {/* Kept narrow on desktop so it stays clear of the yacht in the photo. */}
            <p
              className={cn(
                rise,
                "mt-6 max-w-xl text-lg leading-relaxed font-semibold text-white delay-150 lg:max-w-[21rem] xl:max-w-[22.5rem]"
              )}
            >
              List it on KOS and it books alongside a fleet guests charter every week. You set the
              prices. Our team handles the guests, the crew and the details.
            </p>
          </div>

          <form
            ref={card}
            onSubmit={start}
            noValidate
            className={cn(
              rise,
              "rounded-3xl bg-white p-6 shadow-[0_30px_80px_-30px_rgba(10,20,30,0.7)] delay-300 sm:p-8 lg:col-span-6 lg:ml-auto lg:max-w-[480px]"
            )}
          >
            <h2 className="text-xl font-bold tracking-tight text-primary">
              What could your boat earn?
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              This starts your listing. Change anything later.
            </p>

            <div className="mt-6 grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <Labeled label="Boat type">
                  <select
                    value={values.category}
                    onChange={set("category")}
                    className={cn(fieldClass, "w-full border px-3")}
                  >
                    {LISTING_BOAT_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </Labeled>
              </div>
              <Labeled label="Make" error={err("make")}>
                <MakePicker
                  mode="other"
                  catalog={catalog}
                  value={values.make}
                  // A new make starts its model over.
                  onChange={(make) => change({ make, model: modelForMake(make, values) })}
                  invalid={Boolean(err("make"))}
                  className={cn(fieldClass, "border")}
                />
              </Labeled>
              <Labeled label="Model" error={err("model")}>
                <ModelPicker
                  mode="other"
                  catalog={catalog}
                  make={values.make}
                  value={values.model}
                  onChange={(model) => change({ model })}
                  invalid={Boolean(err("model"))}
                  className={cn(fieldClass, "border")}
                />
              </Labeled>
              <div className="col-span-2 grid grid-cols-3 gap-3">
                <Labeled label="Year" error={err("yearBuilt")}>
                  <select
                    value={values.yearBuilt}
                    onChange={set("yearBuilt")}
                    className={cn(
                      fieldClass,
                      "w-full border px-3",
                      !values.yearBuilt && "text-slate-400"
                    )}
                  >
                    <option value="">Year</option>
                    {BUILD_YEARS.map((y) => (
                      <option key={y} value={y} className="text-slate-900">
                        {y}
                      </option>
                    ))}
                  </select>
                </Labeled>
                <Labeled label="Length (ft)" error={err("lengthFt")}>
                  <Input
                    inputMode="numeric"
                    value={values.lengthFt}
                    onChange={set("lengthFt")}
                    placeholder="55"
                    className={fieldClass}
                  />
                </Labeled>
                <Labeled label="Guests" error={err("capacity")}>
                  <Input
                    inputMode="numeric"
                    value={values.capacity}
                    onChange={set("capacity")}
                    placeholder="12"
                    className={fieldClass}
                  />
                </Labeled>
              </div>
            </div>

            <div
              className={cn(
                "mt-6 rounded-2xl p-5 transition-colors duration-500",
                monthly !== null ? "bg-primary text-white" : "bg-cream"
              )}
              aria-live="polite"
            >
              <div
                className={cn(
                  "flex items-center gap-1.5 text-sm font-medium",
                  monthly !== null ? "text-white/75" : "text-slate-600"
                )}
              >
                Estimated monthly earnings
                <span className="group relative">
                  <button
                    type="button"
                    aria-label="How the estimate is worked out"
                    aria-describedby={tooltipId}
                    className="flex rounded-full opacity-70 hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Info className="h-4 w-4" aria-hidden />
                  </button>
                  <span
                    id={tooltipId}
                    role="tooltip"
                    className="pointer-events-none absolute -right-8 bottom-6 z-10 hidden w-56 rounded-lg bg-slate-900 px-3 py-2 text-xs leading-5 font-normal text-white shadow-lg group-focus-within:block group-hover:block sm:right-auto sm:left-1/2 sm:w-60 sm:-translate-x-1/2"
                  >
                    {TRIPS_PER_MONTH} four-hour trips a month at what KOS boats like yours book for,
                    less KOS&apos;s fee. You set your own rate when you list.
                  </span>
                </span>
              </div>
              <p
                className={cn(
                  "mt-1 text-4xl font-black tracking-tight tabular-nums",
                  monthly !== null ? "text-gold-glow" : "text-slate-300"
                )}
              >
                <RollingNumber value={monthly ?? 0} format={formatCurrency} />
              </p>
              <p
                className={cn(
                  "mt-1 text-xs leading-5",
                  monthly !== null ? "text-white/70" : "text-slate-500"
                )}
              >
                {estimate
                  ? `Boats like yours book for ${formatCurrency(estimate.low)}–${formatCurrency(estimate.high)} per 4-hour trip · ${estimate.sample} comparable KOS boats`
                  : longEnough
                    ? "Not enough boats like this one to compare yet. The team will price it with you."
                    : "Add the length to see an estimate."}
              </p>
            </div>

            <button type="submit" className={cn(goldButton, "mt-5 w-full")}>
              Get started <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          </form>
        </div>
      </section>

      {/* Boatsetter-style bar that follows the owner down the page. */}
      <div
        className={cn(
          "fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 backdrop-blur transition-transform duration-300",
          showBar ? "translate-y-0" : "translate-y-full"
        )}
        inert={!showBar}
      >
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 px-4 py-3 sm:px-8">
          <p className="text-sm font-semibold text-primary sm:text-base">
            {monthly !== null ? (
              <>
                Boats like yours earn about{" "}
                <span className="tabular-nums">{formatCurrency(monthly)}</span> a month
              </>
            ) : (
              "See what your boat could earn on KOS"
            )}
          </p>
          <button
            type="button"
            onClick={backToCard}
            className={cn(goldButton, "h-11 shrink-0 px-6 text-sm")}
          >
            List your boat
          </button>
        </div>
      </div>
    </>
  );
}
