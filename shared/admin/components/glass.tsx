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
 *   <GlassPage backdrop={boat.mainImage} compact>
 *     <GlassHeader title="…" meta={…} actions={…} />
 *     <GlassPanel title="Specs">…</GlassPanel>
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
 * The page shell. With a `backdrop` photo, the photo (blurred and veiled) is
 * the page background edge to edge; without one the page sits on the plain
 * admin canvas. It bleeds over the page area's padding (AdminShell: px-4
 * py-4 md:px-6 md:py-6 xl:px-12) to the screen's edges and sets its own:
 * roomier, with a max width of 84rem, for detail pages; `compact` puts the
 * same padding back at the top bar's max width, 1680px (list pages, the
 * dashboard, the boat page). Fixed caps: a big monitor or a zoomed-out
 * browser gets margins, not stretched-out content.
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
  compact = false,
  fill = false,
  children,
  className,
}: {
  /** A photo URL (ImageKit or a local /images path). */
  backdrop?: string | null;
  compact?: boolean;
  fill?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative isolate -mx-4 -my-4 flex flex-col overflow-clip md:-mx-6 md:-my-6 xl:-mx-12",
        fill ? "min-h-0 flex-1" : "shrink-0 grow",
        compact
          ? "px-4 py-4 md:px-6 md:py-6 xl:px-12"
          : "px-4 py-6 md:px-10 md:py-9 xl:px-14 xl:py-10",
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
          compact ? "max-w-[1680px]" : "max-w-[84rem]",
          fill && "flex min-h-0 flex-1 flex-col"
        )}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Title row: a back arrow on pages you click into, an optional leading
 * visual (an avatar or photo), a meta line under the title, actions on the
 * right.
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
    <header className="mb-4 flex flex-wrap items-center gap-4">
      {back ? <BackButton href={back} /> : null}
      {leading}
      {/* basis-60: on a phone the actions wrap under the title instead of squeezing it. */}
      <div className="min-w-0 flex-1 basis-60">
        <h1 className="line-clamp-2 text-2xl font-semibold tracking-tight break-words text-foreground">
          {title}
        </h1>
        {meta ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {meta}
          </div>
        ) : null}
      </div>
      {/* min-w-0 max-w-full: on a phone a wide row (Money's four pills) scrolls in its own wrapper, not the page. */}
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
    <div className="mr-1.5 flex shrink-0 items-center gap-3">
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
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

/** A frosted card. Pass className="p-0" for edge-to-edge content like a photo. */
export function GlassPanel({
  title,
  aside,
  children,
  className,
}: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("glass-panel flex min-w-0 flex-col gap-3 p-5", className)}>
      {title || aside ? (
        <div className="flex items-center justify-between gap-3">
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
 * sizes={GLASS_HERO_SIZES}); without one it's a plain glass panel.
 */
export function GlassHero({
  photo,
  labelledBy,
  children,
  className,
}: {
  photo?: ReactNode;
  /** The id of the header's title. */
  labelledBy?: string;
  children: ReactNode;
  className?: string;
}) {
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
      className={cn("flex min-w-0 flex-col justify-center gap-0.5 px-5 py-4 md:px-6", className)}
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
