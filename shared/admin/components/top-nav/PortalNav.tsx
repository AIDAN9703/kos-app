"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Settings, type LucideIcon } from "lucide-react";
import type { PortalKey } from "@/shared/lib/constants/navigation-data";
import { cn } from "@/shared/lib/utils/general-utils";
import { NavPill } from "./NavPill";
import { PortalLogo } from "./PortalLogo";
import { PortalSwitcher } from "./PortalSwitcher";
import { TopBand } from "./TopBand";

interface PortalPage {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
}

/** How far the track fades at an end that has more to scroll to. */
const FADE_PX = 32;

/**
 * The most pills that fit in the top row from lg (1024px) beside the logo
 * and the admin's controls, and with their icons from xl (1280px). A bar
 * with more (the admin's seven) keeps them in the track under the top row
 * until xl, where they fit as labels, and shows the icons from 2xl.
 */
const PILLS_WITH_ICONS_AT_XL = 6;

/** Where the pills join the top row: lg, or xl for a bar of more than PILLS_WITH_ICONS_AT_XL. */
type RowFrom = "lg" | "xl";

/**
 * What puts the pills in the top row from that width, written out whole for
 * each (Tailwind only finds whole class names). Below it they're the
 * frosted track under the top row.
 */
const IN_ROW = {
  lg: {
    band: "lg:flex-nowrap lg:gap-x-6",
    nav: "lg:order-none lg:w-auto",
    frame: "lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent",
    scroller: "lg:p-0",
    fits: "lg:overflow-visible",
    // A row that scrolls clips what spills over it: room for the current pill's glow and a focus ring.
    room: "lg:-my-2 lg:py-2",
    pill: "lg:h-10 lg:flex-none",
  },
  xl: {
    // TopBand's row is one 72px line from lg; this one is two lines until xl.
    band: "lg:h-auto lg:py-3 xl:h-[72px] xl:py-0 xl:flex-nowrap xl:gap-x-6",
    nav: "xl:order-none xl:w-auto",
    frame: "xl:overflow-visible xl:rounded-none xl:border-0 xl:bg-transparent",
    scroller: "xl:p-0",
    fits: "xl:overflow-visible",
    room: "xl:-my-2 xl:py-2",
    // NavPill's px-4 waits for 2xl, so seven fit at 1280px.
    pill: "xl:h-10 xl:flex-none xl:px-3 2xl:px-4",
  },
} as const satisfies Record<RowFrom, Record<string, string>>;

/** Where a bar's pills join its top row. */
const rowFromFor = (pageCount: number): RowFrom =>
  pageCount > PILLS_WITH_ICONS_AT_XL ? "xl" : "lg";

/**
 * The pages. Below `rowFrom` (lg; xl for the admin's seven) a frosted
 * track across the bar's width, under the top row: the pills share it
 * equally, and when they don't fit (the admin's seven, and Settings, on a
 * phone) it scrolls sideways, fading at the end that has more, with the
 * current page scrolled into view. From `rowFrom` the pills sit bare in the
 * row; should they not fit there either, the row scrolls and fades the same
 * way rather than running under the controls. A lone pill with no Settings
 * (Marketing's) shows only in the row: below lg it would be a bar that does
 * nothing, and the section rail moves between its pages.
 */
function PillTrack({
  pages,
  settings,
  rowFrom,
}: {
  pages: PortalPage[];
  settings?: { href: string; active: boolean } | null;
  rowFrom: RowFrom;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ start: false, end: false });

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      setMore({ start: el.scrollLeft > 1, end: el.scrollLeft < max - 1 });
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, []);

  const current =
    pages.find((page) => page.active)?.href ?? (settings?.active ? settings.href : null);
  // More pills than room: the track scrolls, in the row too.
  const scrolls = more.start || more.end;
  useEffect(() => {
    const el = scroller.current;
    const pill = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!el || !pill || el.scrollWidth <= el.clientWidth) return;
    el.scrollLeft = pill.offsetLeft - (el.clientWidth - pill.offsetWidth) / 2;
  }, [current, scrolls]);

  const mask = scrolls
    ? `linear-gradient(90deg, transparent, #000 ${more.start ? FADE_PX : 0}px, #000 calc(100% - ${more.end ? FADE_PX : 0}px), transparent)`
    : undefined;
  const style: CSSProperties | undefined = mask
    ? { maskImage: mask, WebkitMaskImage: mask }
    : undefined;
  const row = IN_ROW[rowFrom];
  // Natural widths (px-3) when the track scrolls, so the last pill in view is cut mid-word under the fade.
  const pill = cn("h-9 min-w-fit flex-1 justify-center px-3", row.pill);
  // Icons a size up from where the row starts: xl for most bars, 2xl for the admin's seven.
  const iconFrom = rowFrom === "xl" ? "2xl" : "xl";

  // A role with no pages of its own has only Settings, which is the gear from md.
  if (pages.length === 0 && !settings) return null;

  return (
    <nav
      aria-label="Pages"
      className={cn(
        "order-last w-full min-w-0",
        row.nav,
        pages.length === 0 && "md:hidden",
        pages.length === 1 && !settings && "max-lg:hidden"
      )}
    >
      <div
        className={cn(
          "overflow-hidden rounded-full border border-glass-border bg-glass-strong",
          row.frame
        )}
      >
        {/* The track's padding sits inside the scroller, so a focused pill's ring isn't clipped. */}
        <div
          ref={scroller}
          style={style}
          className={cn(
            "relative flex items-center gap-1 overflow-x-auto p-1 [scrollbar-width:none]",
            row.scroller,
            scrolls ? row.room : row.fits
          )}
        >
          {pages.map((page) => (
            <NavPill
              key={page.href}
              href={page.href}
              label={page.label}
              icon={page.icon}
              active={page.active}
              iconFrom={iconFrom}
              className={pill}
            />
          ))}
          {settings ? (
            // The gear's place below md, where the bar hides it.
            <NavPill
              href={settings.href}
              label="Settings"
              icon={Settings}
              active={settings.active}
              iconFrom={iconFrom}
              className={cn(pill, "md:hidden")}
            />
          ) : null}
        </div>
      </div>
    </nav>
  );
}

/**
 * The one top bar for every portal (admin, broker, owner), in a TopBand:
 * - lg and up, one 72px row: the logo, the portal's name (its switcher) with
 *   a line under it, the pages as labelled pills, then `actions` and the
 *   account menu on the right. The admin's seven pills don't fit there
 *   beside its controls below 1280px, so that bar keeps the two-line layout
 *   until xl.
 * - below lg, the same top row without the pills, and the pages in a
 *   frosted track across the full width under it. Below sm, a bar with
 *   controls (admin, broker) drops the logo and the line under the name to
 *   make room for them; the owner's, with only the avatar, keeps both.
 */
export function PortalNav({
  portal,
  portals,
  home,
  subtitle,
  pages,
  settings,
  actions,
  account,
  width,
}: {
  portal: PortalKey;
  /** The portals this person may open (portalsFor); two or more make the name a switcher. */
  portals: PortalKey[];
  home: string;
  /** The line under the portal's name: today's date, the owner's name. */
  subtitle: string;
  pages: PortalPage[];
  /** Settings, for a portal whose gear is among the `actions` from md: a last pill below md. */
  settings?: { href: string; active: boolean } | null;
  /** Controls before the account menu (search, +, the bell). */
  actions?: ReactNode;
  /** The account menu (AccountMenu). */
  account: ReactNode;
  width?: "app" | "site";
}) {
  const controls = Boolean(actions);
  const rowFrom = rowFromFor(pages.length);
  return (
    <TopBand
      width={width}
      className={cn("flex-wrap gap-x-2 gap-y-3 sm:gap-x-3", IN_ROW[rowFrom].band)}
    >
      <div className="flex min-w-0 shrink-0 items-center gap-3">
        <PortalLogo
          portal={portal}
          href={home}
          className={controls ? "max-sm:hidden" : undefined}
        />
        <PortalSwitcher
          current={portal}
          portals={portals}
          href={home}
          subtitle={subtitle}
          nameOnlyOnPhone={controls}
        />
      </div>

      <PillTrack pages={pages} settings={settings} rowFrom={rowFrom} />

      <div className="ml-auto flex shrink-0 items-center gap-2">
        {actions}
        {account}
      </div>
    </TopBand>
  );
}
