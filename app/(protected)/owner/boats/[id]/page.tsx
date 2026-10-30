import type { Metadata } from "next";
import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Pencil } from "lucide-react";
import type { boatCategoryEnum } from "@/database/schema/enums";
import { BoatInsurancePanel } from "@/features/boats/components/boat-page/BoatInsurancePanel";
import { BoatListingPanel } from "@/features/boats/components/boat-page/BoatListingPanel";
import { boatPageMonth } from "@/features/boats/domain/boat-page";
import { AskMeRow } from "@/features/owner-dashboard/components/AskMePanel";
import { NeedsAttention } from "@/features/owner-dashboard/components/NeedsAttention";
import { OwnerBoatCalendar } from "@/features/owner-dashboard/components/OwnerBoatCalendar";
import { OwnerRatesPanel } from "@/features/owner-dashboard/components/OwnerRatesPanel";
import { ToneChip } from "@/features/owner-dashboard/components/ToneChip";
import { buildOwnerAnalytics } from "@/features/owner-dashboard/owner-analytics";
import { updateMyBoatListingAction } from "@/features/owner-dashboard/owner.actions";
import { attentionItems } from "@/features/owner-dashboard/owner-insights";
import {
  BOAT_FALLBACK_IMAGE,
  categoryLabel,
  isListingInProgress,
  listingChip,
  ownerBoatTab,
  ownerBoatTabs,
  ownerDay,
} from "@/features/owner-dashboard/owner-presentation";
import {
  getMyBoat,
  getMyBoatMonth,
  getMyCharters,
  getMyOwnerView,
  listMyCalendars,
  requireOwnerPortal,
} from "@/features/owner-dashboard/owner.data";
import { ListingVisibilityButton } from "@/features/owner-listing/components/ListingVisibilityButton";
import {
  GLASS_HERO_SIZES,
  GlassColumns,
  GlassHero,
  GlassPage,
  RecordTitle,
} from "@/shared/admin/components/glass";
import { SegmentedNav } from "@/shared/admin/filters/SegmentedPills";
import { Button } from "@/shared/components/ui/button";
import { localDate } from "@/shared/domain/local-time";

/** "Lady Grey · Owner portal": the same read as the page (cached). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const boat = await getMyBoat(id).catch(() => null);
  return { title: boat ? `${boat.name} · Owner portal` : "Boat · Owner portal" };
}

/**
 * One of the owner's boats (PORTALS 4.2): its header with the photo framed
 * beside it (this year's charters and hours, the next charter), then tabs: Calendar (holds,
 * blocks, imports, Connect a calendar), Rates and rules (the Owner role:
 * nets and "Ask me before each booking") and Listing (photos, details and
 * insurance, live at once, on every boat they own).
 *
 * In an admin's "Open as owner" (view.viewOnly) every write is refused on
 * the server, so the tabs show the same panels read-only (no pencils,
 * nothing to block or connect) and the listing's own actions are left out.
 */
export default async function OwnerBoatPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [, { id }, query] = await Promise.all([requireOwnerPortal(), params, searchParams]);
  // Scoped to the signed-in owner: another owner's boat id is a 404.
  const [view, boat] = await Promise.all([getMyOwnerView(), getMyBoat(id)]);
  if (!boat) notFound();
  const now = new Date();
  const tab = ownerBoatTab(query.tab, view.role);
  const today = localDate(now, boat.timezone);
  const flags = attentionItems([boat], now);
  const selfListed = boat.managedBy === "OWNER";
  // The year, make and model only from sm: on a phone the hero keeps to the facts an owner checks.
  const specs = [
    { text: categoryLabel(boat.category) },
    { text: `${boat.lengthFt} ft` },
    { text: `Up to ${boat.capacity} guests` },
    {
      text: [boat.yearBuilt, boat.make, boat.model].filter(Boolean).join(" ") || null,
      wide: true,
    },
    { text: boat.locationLabel },
  ].filter((p): p is { text: string; wide?: boolean } => Boolean(p.text));

  const [month, calendars, charters] = await Promise.all([
    tab === "calendar" ? getMyBoatMonth(boat.id, boatPageMonth(query.month, today)) : null,
    tab === "calendar" ? listMyCalendars(boat.id) : [],
    getMyCharters({ boatId: boat.id }),
  ]);
  const perf = buildOwnerAnalytics(charters, [boat], now).byBoat[0];
  const next = perf?.nextCharter ?? null;

  const chip = listingChip(boat);
  const readOnly = view.viewOnly;
  // Finishing or hiding a listing is a write; read-only, only the public page is left.
  const canContinue = selfListed && isListingInProgress(boat) && !readOnly;
  const canHide = selfListed && boat.listingStatus === "APPROVED" && !readOnly;
  const hasActions = canContinue || boat.active || canHide;

  return (
    <GlassPage width="site">
      <div className="flex flex-col gap-5">
        <GlassHero
          framed
          labelledBy="boat-title"
          photo={
            <Image
              src={boat.mainImage || BOAT_FALLBACK_IMAGE}
              alt=""
              fill
              priority
              sizes={GLASS_HERO_SIZES}
              className="object-cover"
            />
          }
        >
          <div className="flex h-full flex-col justify-between gap-5 p-5">
            <RecordTitle
              id="boat-title"
              back="/owner/boats"
              above={<ToneChip tone={chip.tone}>{chip.label}</ToneChip>}
              title={boat.name}
              meta={specs.map((p, i) => (
                <span key={p.text} className={p.wide ? "max-sm:hidden" : undefined}>
                  {i > 0 ? " · " : null}
                  {p.text}
                </span>
              ))}
            />

            <div className="flex flex-col gap-4">
              {/* This year at a glance, in the My boats card's order, split by hairlines. */}
              <dl className="grid grid-cols-3 divide-x divide-glass-border border-y border-glass-border">
                {/* Short labels on a phone, so each stays on one line. */}
                <HeroFigure
                  label={
                    <>
                      Charters<span className="max-sm:hidden"> this year</span>
                    </>
                  }
                  value={perf?.charters ?? 0}
                />
                <HeroFigure
                  label={
                    <>
                      Hours<span className="max-sm:hidden"> this year</span>
                    </>
                  }
                  value={perf?.hours ?? 0}
                />
                <HeroFigure
                  label={
                    <>
                      Next<span className="max-sm:hidden"> charter</span>
                    </>
                  }
                  value={next ? ownerDay(next.startsAt, next.timezone, now) : "None"}
                  href={next ? `/owner/charters/${next.id}` : undefined}
                />
              </dl>
              {hasActions ? (
                <div className="flex flex-wrap items-center gap-2">
                  {canContinue ? (
                    <Button asChild size="pill">
                      <Link href={`/list-your-boat/${boat.id}`}>
                        <Pencil aria-hidden />
                        Continue listing
                      </Link>
                    </Button>
                  ) : null}
                  {boat.active ? (
                    <Button asChild variant="glass" size="pill">
                      <Link href={`/boats/${boat.id}`}>
                        <ExternalLink aria-hidden />
                        Public listing
                      </Link>
                    </Button>
                  ) : null}
                  {canHide ? <ListingVisibilityButton boatId={boat.id} live={boat.active} /> : null}
                </div>
              ) : null}
            </div>
          </div>
        </GlassHero>

        <SegmentedNav
          label="Boat"
          activeHref={`/owner/boats/${boat.id}?tab=${tab}`}
          links={ownerBoatTabs(view.role).map((t) => ({
            href: `/owner/boats/${boat.id}?tab=${t.key}`,
            label: t.label,
          }))}
          className="self-start"
        />

        {flags.length > 0 ? <NeedsAttention items={flags} /> : null}

        {/* One column on every tab, except Listing's insurance beside it from xl (below). */}
        {tab === "calendar" && month ? (
          <OwnerBoatCalendar
            boatId={boat.id}
            boatName={boat.name}
            timezone={boat.timezone}
            days={month.days}
            items={month.items}
            today={today}
            calendars={calendars}
            readOnly={readOnly}
          />
        ) : null}

        {tab === "rates" ? (
          <OwnerRatesPanel
            boatId={boat.id}
            rates={boat.rates}
            canEdit={view.canSeeMoney}
            readOnly={readOnly}
            // The one booking setting is the panel's last row, not a panel of its own.
            extra={
              <AskMeRow
                boatId={boat.id}
                ownerApproval={boat.ownerApproval}
                instantBook={boat.instantBook}
                readOnly={readOnly}
              />
            }
          />
        ) : null}

        {tab === "listing" ? (
          // Insurance is three short rows: across the whole page its values sat far from their
          // labels, so from xl it takes the side column, as on the staff boat page.
          <GlassColumns
            side={
              <BoatInsurancePanel
                boatId={boat.id}
                timezone={boat.timezone}
                expiry={boat.insuranceExpiry}
                details={boat.insuranceInfo}
                document={boat.insuranceDocumentUrl}
                now={now}
                save={updateMyBoatListingAction}
                readOnly={readOnly}
              />
            }
          >
            <BoatListingPanel
              boatId={boat.id}
              forOwner
              readOnly={readOnly}
              saveListing={updateMyBoatListingAction}
              catalog={[]}
              availableAddOns={[]}
              values={{
                // The record's own name and title, not the shown one (boat.name): the owner's
                // listing has no name row (forOwner), and photos file under the boat's own name.
                name: boat.listingName.name,
                displayTitle: boat.listingName.displayTitle,
                description: boat.description,
                category: boat.category as (typeof boatCategoryEnum.enumValues)[number],
                featured: false,
                featuredOrder: null,
                ownerNotes: null,
                make: boat.make,
                model: boat.model,
                yearBuilt: boat.yearBuilt,
                lengthFt: boat.lengthFt,
                sleeps: boat.sleeps,
                bathrooms: boat.bathrooms,
                features: boat.features,
                safetyEquipment: boat.safetyEquipment,
                photos: boat.photos,
                addOns: [],
                addOnNames: [],
                locationLabel: boat.locationLabel,
                locationCoordinates: null,
                crewRequired: false,
                crewIncluded: false,
                dayCharter: false,
                termCharter: false,
                fuelIncluded: false,
              }}
            />
          </GlassColumns>
        ) : null}
      </div>
    </GlassPage>
  );
}

/** One of the hero's figures; the next charter opens its page. */
function HeroFigure({ label, value, href }: { label: ReactNode; value: ReactNode; href?: string }) {
  // A label that still takes two lines keeps the values lined up at the bottom.
  const body = (
    <>
      <dt className="text-[13px] leading-snug text-muted-foreground">{label}</dt>
      <dd className="truncate text-lg font-semibold text-foreground tabular-nums">{value}</dd>
    </>
  );
  return (
    <div className="flex min-w-0 flex-col justify-between px-3 py-3 first:pl-0 sm:px-5 sm:first:pl-0">
      {href ? (
        <Link
          href={href}
          className="-mx-2 -my-1 flex h-full flex-col justify-between rounded-xl px-2 py-1 transition-colors outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring"
        >
          {body}
        </Link>
      ) : (
        body
      )}
    </div>
  );
}
