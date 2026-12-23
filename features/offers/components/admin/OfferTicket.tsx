import type { ReactNode } from "react";
import Link from "next/link";
import { Badge } from "@/shared/components/ui/badge";
import { cn } from "@/shared/lib/utils/general-utils";
import {
  daysWords,
  dealFigure,
  hurryWords,
  minimumWords,
  offerGroup,
  usedPercent,
  usedWords,
  whoWords,
  type OfferGroup,
} from "./offer-words";
import type { TicketOffer } from "./offer-form-state";

/** The stub's color says where the offer stands: pink is on, blue is coming up, grey is over. */
const STUB: Record<OfferGroup, string> = {
  live: "bg-badge-offer text-badge-offer-foreground",
  soon: "bg-badge-info text-badge-info-foreground",
  over: "bg-badge-neutral text-badge-neutral-foreground",
};

/** Two half circles cut out where the stub tears off. A mask, so the page shows through them. */
const NOTCHES =
  "radial-gradient(circle 0.625rem at var(--stub) 0, transparent 97%, #000) top / 100% 51% no-repeat, radial-gradient(circle 0.625rem at var(--stub) 100%, transparent 97%, #000) bottom / 100% 51% no-repeat";

/**
 * An offer as a ticket: the deal in large type on a colored stub, then the code, who it's for,
 * its days and its two counts. The list, one offer's page and the form's live preview all draw
 * this one. It sizes itself by its own width: a wide one (an offer's page) sets the counts in
 * large figures on the right.
 *
 * With `href` the whole ticket opens the offer; `action` (Copy link) stays a button of its own.
 */
export function OfferTicket({
  offer,
  now,
  href,
  action,
}: {
  offer: TicketOffer;
  now: Date;
  href?: string;
  action?: ReactNode;
}) {
  const group = offerGroup(offer.status);
  const figure = dealFigure(offer);
  const hurry = hurryWords(offer, now);
  const minimum = minimumWords(offer.minCharterCents);
  const percent = usedPercent(offer);
  const code = offer.code || "CODE";
  const Code = href ? "h2" : "p";
  return (
    <div className="@container relative h-full rounded-panel transition-shadow has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring has-[a:focus-visible]:ring-offset-2 has-[a:focus-visible]:ring-offset-background">
      <div
        style={{ mask: NOTCHES }}
        className={cn(
          "flex h-full overflow-hidden rounded-panel bg-glass transition-colors [--stub:6.5rem] @sm:[--stub:9.5rem] @2xl:[--stub:15rem]",
          href && "hover:bg-secondary"
        )}
      >
        <div
          className={cn(
            "flex w-(--stub) shrink-0 flex-col justify-center py-5 pr-2 pl-4 @sm:px-5 @2xl:px-8 @2xl:py-8",
            STUB[group]
          )}
        >
          <p className={cn("font-semibold", figure === null && "opacity-60")}>
            <span className={cn("block tracking-tight", figureSize(figure))}>{figure ?? "?"}</span>{" "}
            <span className="block text-lead @2xl:text-heading">off</span>
          </p>
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-4 border-l-2 border-dashed border-background p-4 pl-5 @2xl:flex-row @2xl:items-center @2xl:gap-8 @2xl:p-8">
          <div className="min-w-0 @2xl:flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Code
                className={cn(
                  "font-semibold tracking-wide break-all",
                  // A long code stays on one line where it can.
                  code.length > 12
                    ? "text-lead @sm:text-heading"
                    : "text-heading @2xl:text-display",
                  !offer.code && "opacity-60"
                )}
              >
                {href ? (
                  // The link covers the ticket; its words are the code.
                  <Link
                    href={href}
                    className="outline-none after:absolute after:inset-0 after:content-['']"
                  >
                    {code}
                  </Link>
                ) : (
                  code
                )}
              </Code>
              {hurry ? <Badge tone="warning">{hurry}</Badge> : null}
            </div>
            <p className="mt-1.5 text-meta font-semibold @2xl:text-body">{daysWords(offer, now)}</p>
            <p className="text-meta text-muted-foreground @2xl:text-body">{whoWords(offer)}</p>
            {minimum ? (
              <p className="text-meta text-muted-foreground @2xl:text-body">{minimum}</p>
            ) : null}
          </div>
          <div className={cn("@2xl:shrink-0", percent !== null && "@2xl:w-52")}>
            {percent !== null ? (
              <div aria-hidden className="mb-2 h-1.5 overflow-hidden rounded-full bg-chart-muted">
                <div className="h-full rounded-full bg-chart-3" style={{ width: `${percent}%` }} />
              </div>
            ) : null}
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="whitespace-nowrap">
                <p className="text-meta font-semibold tabular-nums @2xl:text-heading">
                  {usedWords(offer)}
                </p>
                {offer.used > 0 ? (
                  <p className="text-meta text-muted-foreground tabular-nums @2xl:text-body">
                    {offer.booked.toLocaleString("en-US")} booked
                  </p>
                ) : null}
              </div>
              {action ? <div className="relative z-10 shrink-0">{action}</div> : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The deal as large as its stub allows: "10%" and "$200" at full size, "$1,250.50" smaller. */
function figureSize(figure: string | null): string {
  const letters = figure?.length ?? 1;
  if (letters <= 4) return "text-display @sm:text-4xl @2xl:text-6xl";
  if (letters <= 6) return "text-heading @sm:text-display @2xl:text-5xl";
  return "text-body break-all @sm:text-heading @2xl:text-4xl";
}
