import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Pencil } from "lucide-react";
import type { boatCategoryEnum } from "@/database/schema/enums";
import { BoatInsurancePanel } from "@/features/boats/components/boat-page/BoatInsurancePanel";
import { BoatListingPanel } from "@/features/boats/components/boat-page/BoatListingPanel";
import { boatPageMonth } from "@/features/boats/domain/boat-page";
import { AskMePanel } from "@/features/owner-dashboard/components/AskMePanel";
import { StatusChip } from "@/features/owner-dashboard/components/FleetGrid";
import { NeedsAttention } from "@/features/owner-dashboard/components/NeedsAttention";
import { OwnerBoatCalendar } from "@/features/owner-dashboard/components/OwnerBoatCalendar";
import { OwnerRatesPanel } from "@/features/owner-dashboard/components/OwnerRatesPanel";
import { buildOwnerAnalytics } from "@/features/owner-dashboard/owner-analytics";
import { updateMyBoatListingAction } from "@/features/owner-dashboard/owner.actions";
import { attentionItems } from "@/features/owner-dashboard/owner-insights";
import {
  BOAT_FALLBACK_IMAGE,
  categoryLabel,
  isListingInProgress,
  ownerBoatTab,
  ownerBoatTabs,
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
import { BackButton } from "@/shared/admin/components/BackButton";
import { GLASS_HERO_SIZES, GlassHero, GlassPage, GlassStat } from "@/shared/admin/components/glass";
import { SegmentedNav } from "@/shared/admin/filters/SegmentedPills";
import { Button } from "@/shared/components/ui/button";
import { localDate } from "@/shared/domain/local-time";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";

/**
 * One of the owner's boats (PORTALS 4.2): its header over its photo (this
 * year's charters and hours, the next charter), then tabs: Calendar (holds,
 * blocks, imports, Connect a calendar), Rates and rules (the Owner role:
 * nets and "Ask me before each booking") and Listing (photos, details and
 * insurance, live at once, on every boat they own).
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
  const specs = [
    categoryLabel(boat.category),
    `${boat.lengthFt} ft`,
    `Up to ${boat.capacity} guests`,
    [boat.yearBuilt, boat.make, boat.model].filter(Boolean).join(" ") || null,
    boat.locationLabel,
  ].filter(Boolean);

  const [month, calendars, charters] = await Promise.all([
    tab === "calendar" ? getMyBoatMonth(boat.id, boatPageMonth(query.month, today)) : null,
    tab === "calendar" ? listMyCalendars(boat.id) : [],
    getMyCharters({ boatId: boat.id }),
  ]);
  const perf = buildOwnerAnalytics(charters, [boat], now).byBoat[0];
  const next = perf?.nextCharter ?? null;

  return (
    <GlassPage compact>
      <GlassHero
        labelledBy="boat-title"
        className="mb-4"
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
        <div className="flex flex-col gap-6 p-5 @4xl/hero:min-h-[260px] @4xl/hero:justify-between md:p-8">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <BackButton href="/owner/boats" />
              <h1
                id="boat-title"
                className="min-w-0 text-2xl leading-tight font-semibold tracking-tight text-foreground sm:text-3xl md:text-[40px]"
              >
                {boat.name}
              </h1>
              <StatusChip boat={boat} />
            </div>
            <p className="text-[15px] text-foreground/85">{specs.join(" · ")}</p>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="grid w-full grid-cols-2 gap-2.5 sm:w-auto sm:grid-cols-[repeat(3,150px)]">
              <GlassStat size="lg" label="Charters this year" value={perf?.charters ?? 0} />
              <GlassStat size="lg" label="Hours this year" value={perf?.hours ?? 0} />
              {next ? (
                <Link
                  href={`/owner/charters/${next.id}`}
                  className="col-span-2 rounded-2xl transition-[filter] outline-none hover:brightness-125 focus-visible:ring-2 focus-visible:ring-ring sm:col-span-1"
                >
                  <GlassStat
                    size="lg"
                    label="Next charter"
                    value={formatBoatLocal(next.startsAt, next.timezone, "MMM d")}
                    className="h-full"
                  />
                </Link>
              ) : (
                <GlassStat
                  size="lg"
                  label="Next charter"
                  value="None booked"
                  className="col-span-2 sm:col-span-1"
                />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selfListed && isListingInProgress(boat) ? (
                <Button asChild className="h-11 gap-1.5 rounded-full px-5 font-semibold">
                  <Link href={`/list-your-boat/${boat.id}`}>
                    <Pencil aria-hidden />
                    Continue listing
                  </Link>
                </Button>
              ) : null}
              {boat.active ? (
                <Button asChild variant="glass" className="h-11 gap-1.5 border-0 px-5">
                  <Link href={`/boats/${boat.id}`}>
                    <ExternalLink aria-hidden />
                    Public listing
                  </Link>
                </Button>
              ) : null}
              {selfListed && boat.listingStatus === "APPROVED" ? (
                <ListingVisibilityButton boatId={boat.id} live={boat.active} />
              ) : null}
            </div>
          </div>
        </div>
      </GlassHero>

      <div className="flex flex-col gap-4">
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

        {/* Every tab runs the hero's full width; two panels split 7/5 from xl, like the staff boat page. */}
        {tab === "calendar" && month ? (
          <OwnerBoatCalendar
            boatId={boat.id}
            boatName={boat.name}
            timezone={boat.timezone}
            days={month.days}
            items={month.items}
            today={today}
            calendars={calendars}
          />
        ) : null}

        {tab === "rates" ? (
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
            <OwnerRatesPanel
              boatId={boat.id}
              rates={boat.rates}
              canEdit={view.canSeeMoney}
              className="xl:col-span-7"
            />
            <div className="min-w-0 xl:col-span-5">
              <AskMePanel
                boatId={boat.id}
                ownerApproval={boat.ownerApproval}
                instantBook={boat.instantBook}
              />
            </div>
          </div>
        ) : null}

        {tab === "listing" ? (
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
            <BoatListingPanel
              className="xl:col-span-7"
              boatId={boat.id}
              forOwner
              saveListing={updateMyBoatListingAction}
              catalog={[]}
              availableAddOns={[]}
              values={{
                name: boat.name,
                displayTitle: null,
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
            <div className="min-w-0 xl:col-span-5">
              <BoatInsurancePanel
                boatId={boat.id}
                timezone={boat.timezone}
                expiry={boat.insuranceExpiry}
                details={boat.insuranceInfo}
                document={boat.insuranceDocumentUrl}
                now={now}
                save={updateMyBoatListingAction}
              />
            </div>
          </div>
        ) : null}
      </div>
    </GlassPage>
  );
}
