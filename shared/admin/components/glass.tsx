import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { Image as IKImage } from "@imagekit/next";
import { Plus } from "lucide-react";
import { BackButton } from "@/shared/admin/components/BackButton";
import { Button } from "@/shared/components/ui/button";
import { getImageKitProps } from "@/shared/lib/utils/imagekit";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The admin's glass look: frosted panels on the admin canvas, or over a
 * page's own photo, blurred and veiled. Colors come from the theme tokens
 * (--glass*, see globals.css), so the same pieces work in either theme.
 *
 *   <GlassPage backdrop={boat.mainImage}>
 *     <GlassHeader title="…" meta={…} actions={…} />
 *     <GlassColumns side={<GlassPanel title="Money">…</GlassPanel>}>
 *       <GlassPanel title="Specs">…</GlassPanel>
 *     </GlassColumns>
 *   </GlassPage>
 */

function Backdrop({ src }: { src: string }) {
  const className = "absolute inset-0 h-full w-full scale-110 object-cover blur-2xl saturate-125";
  if (src.includes("ik.imagekit.io/")) {
    const props = getImageKitProps(src, "secondary");
    return (
      <IKImage
        src={props.src}
        alt=""
        width={props.width}
        height={props.height}
        sizes="100vw"
        transformation={props.transformation}
        className={className}
      />
    );
  }
  return <Image src={src} alt="" fill sizes="640px" className={className} />;
}

/**
 * The page shell, one frame for every page. With a `backdrop` photo, the
 * photo (blurred and veiled) is the page background edge to edge; without
 * one the page sits on the plain canvas. It bleeds over the page area's
 * padding (the shells' <main>: px-4 py-4 md:px-6 md:py-6 xl:px-12, the top
 * bar's gutters) to the screen's edges, then caps its content the way the
 * top bar caps its row, so the content's left edge is always the logo's:
 * - `width="app"` (the default; the admin and broker portals, lists and
 *   records alike): the same gutters back, at most 1680px wide.
 * - `width="site"` (the owner portal and the owner's links): the website's
 *   frame, 1200px with px-4 sm:px-8 inside it, like /profile.
 * Fixed caps: a big monitor or a zoomed-out browser gets margins, not
 * stretched-out content.
 *
 * By default it grows with its content so the page scrolls. `fill` makes it
 * exactly the page area's height instead, for list pages whose table scrolls
 * inside (see AdminListShell). overflow-clip, not hidden: it trims the
 * blurred photo without trapping the scroll.
 *
 * Inside it, the theme's border and muted colors become their glass
 * versions, so existing components (rows, chips, hovers) turn translucent
 * on their own. Menus and dialogs render outside it and stay solid.
 */
export function GlassPage({
  backdrop,
  width = "app",
  fill = false,
  children,
  className,
}: {
  /** A photo URL (ImageKit or a local /images path). */
  backdrop?: string | null;
  width?: "app" | "site";
  fill?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const site = width === "site";
  return (
    <div
      className={cn(
        "relative isolate -mx-4 -my-4 flex flex-col overflow-clip py-4 md:-mx-6 md:-my-6 md:py-6 xl:-mx-12",
        !site && "px-4 md:px-6 xl:px-12",
        fill ? "min-h-0 flex-1" : "shrink-0 grow",
        "[--border:var(--glass-border)] [--muted:var(--glass-inset)]",
        className
      )}
    >
      {backdrop ? (
        <div aria-hidden className="absolute inset-0 -z-10">
          <Backdrop src={backdrop} />
          <div className="absolute inset-0 [background:var(--glass-veil)]" />
        </div>
      ) : null}
      <div
        className={cn(
          "mx-auto w-full",
          site ? "max-w-[1200px] px-4 sm:px-8" : "max-w-[1680px]",
          fill && "flex min-h-0 flex-1 flex-col"
        )}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Two columns from xl: the main stack and a side stack, each its own flex
 * column with the panels' 20px gap, so panels of different heights never
 * share a grid row and a short panel leaves no hole beside a long one.
 * `split` gives the main column 8 or 7 of 12. Below xl it's one column, the
 * main stack first, or the side's with `sideFirst` (a trip's money on a
 * phone). Without a `side` the main stack takes the full width.
 *
 * `sticky` keeps the side in view while the main column scrolls, at the
 * page's top line (top-0: a sticky box already stops at the scroller's
 * padding, the page area's 24px). It never runs past the screen: at most
 * the screen less the top bar (--top-bar-h) and 24px above and below,
 * scrolling inside when it's taller. The scroll box reaches 20px past the
 * panels on each side and below, so their shadows aren't cut and the
 * scrollbar sits in the gutter.
 */
export function GlassColumns({
  side,
  sideLabel,
  split = "8/4",
  sideFirst = false,
  sticky = false,
  children,
  className,
}: {
  side?: ReactNode;
  /** Makes the side an <aside> with this name ("Money"). */
  sideLabel?: string;
  split?: "8/4" | "7/5";
  sideFirst?: boolean;
  sticky?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const Side = sideLabel ? "aside" : "div";
  return (
    <div className={cn("grid grid-cols-1 items-start gap-5 xl:grid-cols-12", className)}>
      <div
        className={cn(
          "flex min-w-0 flex-col gap-5",
          !side ? "xl:col-span-12" : split === "7/5" ? "xl:col-span-7" : "xl:col-span-8"
        )}
      >
        {children}
      </div>
      {side ? (
        <Side
          aria-label={sideLabel}
          className={cn(
            "flex min-w-0 flex-col gap-5",
            split === "7/5" ? "xl:col-span-5" : "xl:col-span-4",
            sideFirst && "max-xl:order-first",
            sticky &&
              "xl:sticky xl:top-0 xl:-mx-5 xl:max-h-[calc(100svh-var(--top-bar-h,73px)-3rem)] xl:overflow-y-auto xl:px-5 xl:pb-5 xl:[scrollbar-width:thin]"
          )}
        >
          {side}
        </Side>
      ) : null}
    </div>
  );
}

/**
 * Title row: a back arrow on pages you click into, an optional leading
 * visual (an avatar or photo), a meta line under the title, actions on the
 * right. 20px from the content under it, as between panels.
 */
export function GlassHeader({
  back,
  leading,
  title,
  meta,
  actions,
}: {
  /** The page above (e.g. "/admin/trips"); see BackButton. */
  back?: string;
  leading?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    // min-h-10: the title sits on the same line with or without a 40px back arrow, + or pills.
    <header className="mb-5 flex min-h-10 flex-wrap items-center gap-4">
      {back ? <BackButton href={back} /> : null}
      {leading}
      {/* basis-60: on a phone the actions wrap under the title instead of squeezing it. */}
      <div className="min-w-0 flex-1 basis-60">
        <h1 className="line-clamp-2 text-2xl font-semibold tracking-tight break-words text-title">
          {title}
        </h1>
        {meta ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {meta}
          </div>
        ) : null}
      </div>
      {/* min-w-0 max-w-full: on a phone a wide row (Money's four pills) scrolls in its own track, not the page. */}
      {actions ? (
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}

/**
 * A list page's title with its round gold + right after it (Trips, Boats,
 * People), for toolbars that put the title on the same row as search and the
 * pills. The + is a link (`href`) or a button (`onClick`), labelled "New …".
 */
export function ListTitle({
  title,
  add,
}: {
  title: ReactNode;
  add?: { label: string; href?: string; onClick?: () => void };
}) {
  const plus = <Plus className="size-4" />;
  return (
    <div className="mr-1.5 flex min-h-10 shrink-0 items-center gap-3">
      <h1 className="text-2xl font-semibold tracking-tight text-title">{title}</h1>
      {add?.href ? (
        <Button asChild size="icon" className="rounded-full">
          <Link href={add.href} aria-label={add.label} title={add.label}>
            {plus}
          </Link>
        </Button>
      ) : add ? (
        <Button
          type="button"
          size="icon"
          className="rounded-full"
          aria-label={add.label}
          title={add.label}
          onClick={add.onClick}
        >
          {plus}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * A frosted card. It owns its insides: 20px padding, the title row (the
 * title, an `aside` on the right) and 16px between what it holds.
 * `className` is for layout only (width, grid placement, order), never
 * padding, gap or radius. For other insides:
 * - `rows`: hairline rows that carry their own padding (EditRow,
 *   EditableField), stacked with no gap and a thin bottom.
 * - `flush`: edge to edge (a photo, a table, a strip of GlassFigures),
 *   clipped to the corners; a title keeps the padding above it.
 * An `id` makes it a link's target (a trip's #messages).
 */
export function GlassPanel({
  id,
  title,
  aside,
  flush = false,
  rows = false,
  children,
  className,
}: {
  id?: string;
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
} & ({ flush?: boolean; rows?: never } | { rows?: boolean; flush?: never })) {
  return (
    <section
      id={id}
      className={cn(
        "glass-panel flex min-w-0 flex-col",
        flush ? "overflow-hidden" : rows ? "px-5 pt-5 pb-1" : "gap-4 p-5",
        className
      )}
    >
      {title || aside ? (
        <div className={cn("flex items-center justify-between gap-3", flush && "px-5 pt-5 pb-4")}>
          {title ? (
            <h2 className="text-[15px] font-semibold tracking-tight text-foreground">{title}</h2>
          ) : (
            <span />
          )}
          {aside}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/**
 * A record's header panel (a trip, a boat, an owner): the same glass as
 * every other panel, with the record's photo on the right fading into it, so
 * the words on the left sit on glass, not on a flat fill. The switch goes by
 * the hero's own width, not the screen's: below 56rem (a phone, a tablet,
 * the owner's one-column pages) the photo is a band across the top instead,
 * fading out above the words, so no text sits on a bright hull. Classes
 * inside that follow the same switch use the `@4xl/hero:` variant. Pass the
 * photo element (an <Image fill> or an ImageKit image sized to its box,
 * sizes={GLASS_HERO_SIZES}); without one it's a plain glass panel. The
 * title block is RecordTitle.
 *
 * `framed` shows the photo as a picture with hard, rounded edges, inset in
 * the panel, instead of fading it in: on the owner's light theme a fade
 * turns the hull milky. Below 56rem it's a band across the top (144px
 * tall on a phone, 176px from sm), above the words; from 56rem it's the
 * right 42%, as tall as the words, which keep the rest.
 */
export function GlassHero({
  photo,
  framed = false,
  labelledBy,
  children,
  className,
}: {
  photo?: ReactNode;
  framed?: boolean;
  /** The id of the header's title. */
  labelledBy?: string;
  children: ReactNode;
  className?: string;
}) {
  if (photo && framed) {
    return (
      <section
        aria-labelledby={labelledBy}
        className={cn(
          "glass-panel @container/hero relative isolate overflow-hidden p-0",
          className
        )}
      >
        <div className="flex flex-col @4xl/hero:grid @4xl/hero:grid-cols-[minmax(0,1fr)_42%]">
          {/* Inset 8px, with the panel's radius less the inset, so the corners run parallel. */}
          <div
            aria-hidden
            className="relative m-2 mb-0 h-36 overflow-hidden rounded-[calc(var(--panel-radius,1.5rem)_-_0.5rem)] sm:h-44 @4xl/hero:order-last @4xl/hero:mb-2 @4xl/hero:ml-0 @4xl/hero:h-auto @4xl/hero:min-h-56"
          >
            {photo}
          </div>
          <div className="min-w-0">{children}</div>
        </div>
      </section>
    );
  }
  return (
    <section
      aria-labelledby={labelledBy}
      className={cn("glass-panel @container/hero relative isolate overflow-hidden p-0", className)}
    >
      {photo ? (
        // Beside the words, the masked layer spans the whole panel and the photo sits in its right
        // 58%: a masked layer that starts mid-panel leaves a hairline seam at its edge in Chrome.
        // As a band, the fade is clear before the first line of text (pt-32 + the header's padding).
        <div
          aria-hidden
          className="absolute inset-x-0 top-0 -z-10 h-44 [mask-image:linear-gradient(to_bottom,black_35%,transparent_85%)] @4xl/hero:inset-y-0 @4xl/hero:h-auto @4xl/hero:[mask-composite:intersect] @4xl/hero:[mask-image:linear-gradient(to_right,transparent_45%,rgb(0_0_0/0.35)_60%,rgb(0_0_0/0.9)_82%),linear-gradient(to_top,transparent,black_50%)]"
        >
          <div className="absolute inset-0 @4xl/hero:left-[42%]">{photo}</div>
        </div>
      ) : null}
      <div className={photo ? "pt-32 @4xl/hero:pt-0" : undefined}>{children}</div>
    </section>
  );
}

/** The `sizes` for a GlassHero photo: the full width as a band, about 60% beside the words. */
export const GLASS_HERO_SIZES = "(min-width: 1280px) 60vw, 100vw";

/**
 * A record's title, the same in every record header (a trip, a lead, a
 * boat, an owner, a person, the owner's boat and charter): the back arrow,
 * an optional `leading` visual (an avatar), then a line `above` the title
 * (the ref, chips, when it was made), the title at 30px on a phone and 36px
 * from md, and a `meta` line under it. `titleAside` (a person's role chips)
 * sits right of the title from sm, and on its own line under it on a phone.
 * Give the title an `id` for the header's labelledBy.
 */
export function RecordTitle({
  id,
  back,
  leading,
  above,
  title,
  titleAside,
  meta,
  className,
}: {
  id?: string;
  /** The page above (e.g. "/admin/trips"); see BackButton. */
  back?: string;
  leading?: ReactNode;
  above?: ReactNode;
  title: ReactNode;
  titleAside?: ReactNode;
  meta?: ReactNode;
  className?: string;
}) {
  const heading = (
    <h1
      id={id}
      // Three lines on a phone, where a long boat name at 30px needs them; two from md.
      className={cn(
        "line-clamp-3 text-3xl leading-[1.15] font-semibold tracking-tight break-words text-title md:line-clamp-2 md:text-4xl",
        titleAside && "min-w-0"
      )}
    >
      {title}
    </h1>
  );
  return (
    <div className={cn("flex min-w-0 items-start gap-3 md:gap-4", className)}>
      {back ? <BackButton href={back} /> : null}
      {leading}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {above ? (
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {above}
          </div>
        ) : null}
        {titleAside ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {heading}
            <div className="flex basis-full flex-wrap gap-1 sm:basis-auto">{titleAside}</div>
          </div>
        ) : (
          heading
        )}
        {meta ? <div className="text-[15px] leading-snug text-foreground/90">{meta}</div> : null}
      </div>
    </div>
  );
}

/**
 * One headline figure in a panel: what it is, the number, and an optional
 * line under it. Several sit in one `<dl>`, split by hairlines rather than
 * boxed (the owner's and the broker's Earnings).
 */
export function GlassFigure({
  label,
  value,
  line,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  line?: ReactNode;
  className?: string;
}) {
  return (
    <div
      // Top-aligned on the panel's 20px edge, so figures side by side share one label line.
      className={cn("flex min-w-0 flex-col justify-start gap-0.5 px-5 py-4", className)}
    >
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold text-foreground tabular-nums">{value}</dd>
      {line ? <dd className="text-[13px] text-muted-foreground">{line}</dd> : null}
    </div>
  );
}

/** A label + value chip, for stats laid over photos or in a row. `lg` for headline numbers. */
export function GlassStat({
  label,
  value,
  size = "sm",
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  size?: "sm" | "lg";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "glass-chip backdrop-blur-xl",
        size === "lg" ? "flex flex-col justify-between px-4 py-3" : "px-3.5 py-2",
        className
      )}
    >
      {/* Headline labels wrap on narrow screens rather than cut off. */}
      <p
        className={cn(
          "text-muted-foreground",
          size === "lg" ? "text-xs leading-snug" : "truncate text-xs"
        )}
      >
        {label}
      </p>
      <p
        className={cn(
          "font-semibold tabular-nums text-foreground",
          size === "lg" ? "mt-1 text-xl leading-tight tracking-tight" : "text-sm"
        )}
      >
        {value}
      </p>
    </div>
  );
}
