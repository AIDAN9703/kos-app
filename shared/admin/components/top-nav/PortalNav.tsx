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
 * The pages. Below lg a frosted track across the bar's width: the pills
 * share it equally, and when they don't fit (the admin's seven on a phone)
 * it scrolls sideways, fading at the end that has more, with the current
 * page scrolled into view. From lg the pills sit bare in the row.
 */
function PillTrack({
  pages,
  settings,
}: {
  pages: PortalPage[];
  settings?: { href: string; active: boolean } | null;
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
  useEffect(() => {
    const el = scroller.current;
    const pill = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!el || !pill || el.scrollWidth <= el.clientWidth) return;
    el.scrollLeft = pill.offsetLeft - (el.clientWidth - pill.offsetWidth) / 2;
  }, [current]);

  const mask =
    more.start || more.end
      ? `linear-gradient(90deg, transparent, #000 ${more.start ? FADE_PX : 0}px, #000 calc(100% - ${more.end ? FADE_PX : 0}px), transparent)`
      : undefined;
  const style: CSSProperties | undefined = mask
    ? { maskImage: mask, WebkitMaskImage: mask }
    : undefined;
  // Natural widths (px-3) when the track scrolls, so the last pill in view is cut mid-word under the fade.
  const pill = "h-9 min-w-fit flex-1 justify-center px-3 lg:h-10 lg:flex-none lg:px-3";

  // A role with no pages of its own (Marketing) has only Settings, which is the gear from md.
  if (pages.length === 0 && !settings) return null;

  return (
    <nav
      aria-label="Pages"
      className={cn(
        "order-last w-full min-w-0 lg:order-none lg:w-auto",
        pages.length === 0 && "md:hidden"
      )}
    >
      <div className="overflow-hidden rounded-full border border-glass-border bg-glass-strong lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent">
        {/* The track's padding sits inside the scroller, so a focused pill's ring isn't clipped. */}
        <div
          ref={scroller}
          style={style}
          className="relative flex items-center gap-1 overflow-x-auto p-1 [scrollbar-width:none] lg:overflow-visible lg:p-0"
        >
          {pages.map((page) => (
            <NavPill
              key={page.href}
              href={page.href}
              label={page.label}
              icon={page.icon}
              active={page.active}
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
 *   account menu on the right.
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
  return (
    <TopBand
      width={width}
      className="flex-wrap gap-x-2 gap-y-3 sm:gap-x-3 lg:flex-nowrap lg:gap-x-6"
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

      <PillTrack pages={pages} settings={settings} />

      <div className="ml-auto flex shrink-0 items-center gap-2">
        {actions}
        {account}
      </div>
    </TopBand>
  );
}
