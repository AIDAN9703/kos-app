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
  getMyOwnerView,
  listMyCalendars,
} from "@/features/owner-dashboard/owner.data";
import { ListingVisibilityButton } from "@/features/owner-listing/components/ListingVisibilityButton";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { SegmentedNav } from "@/shared/admin/filters/SegmentedPills";
import { localDate } from "@/shared/domain/local-time";
import { requireOwner } from "@/shared/lib/utils/auth-utils";

const pill =
  "flex h-10 items-center gap-1.5 rounded-full px-5 text-sm font-semibold transition-[filter] hover:brightness-110";

/**
 * One of the owner's boats (PORTALS 4.2), over its photo, with tabs:
 * Calendar (holds, blocks, imports, Connect a calendar), Rates and rules
 * (the Owner role: nets and "Ask me before each booking") and Listing
 * (photos, details and insurance, live at once, on every boat they own).
 */
export default async function OwnerBoatPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [, { id }, query] = await Promise.all([requireOwner(), params, searchParams]);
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
  ].filter(Boolean);

  const [month, calendars] =
    tab === "calendar"
      ? await Promise.all([getMyBoatMonth(boat.id, boatPageMonth(query.month, today)), listMyCalendars(boat.id)])
      : [null, []];

  return (
    <GlassPage backdrop={boat.mainImage}>
      <GlassHeader
        back="/owner/boats"
        leading={
          <span className="relative size-16 shrink-0 overflow-hidden rounded-2xl ring-2 ring-glass-border">
            <Image src={boat.mainImage || BOAT_FALLBACK_IMAGE} alt="" fill sizes="64px" className="object-cover" />
          </span>
        }
        title={boat.name}
        meta={
          <>
            <StatusChip boat={boat} />
            <span>{specs.join(" · ")}</span>
            {boat.locationLabel ? <span>· {boat.locationLabel}</span> : null}
          </>
        }
        actions={
          <>
            {boat.active ? (
              <Link href={`/boats/${boat.id}`} className={`${pill} bg-glass-strong text-foreground`}>
                <ExternalLink aria-hidden className="size-4" /> Public listing
              </Link>
            ) : null}
            {selfListed && isListingInProgress(boat) ? (
              <Link
                href={`/list-your-boat/${boat.id}`}
                className={`${pill} bg-primary text-primary-foreground shadow-[0_8px_30px_-8px_var(--primary)]`}
              >
                <Pencil aria-hidden className="size-4" />
                Continue listing
              </Link>
            ) : null}
            {selfListed && boat.listingStatus === "APPROVED" ? (
              <ListingVisibilityButton boatId={boat.id} live={boat.active} />
            ) : null}
          </>
        }
      />

      <div className="flex flex-col gap-4">
        <SegmentedNav
          label="Boat"
          activeHref={`/owner/boats/${boat.id}?tab=${tab}`}
          links={ownerBoatTabs(view.role).map((t) => ({ href: `/owner/boats/${boat.id}?tab=${t.key}`, label: t.label }))}
          className="self-start"
        />

        {flags.length > 0 ? <NeedsAttention items={flags} /> : null}

        {tab === "calendar" && month ? (
          <div className="max-w-4xl">
            <OwnerBoatCalendar
              boatId={boat.id}
              boatName={boat.name}
              timezone={boat.timezone}
              days={month.days}
              items={month.items}
              today={today}
              calendars={calendars}
            />
          </div>
        ) : null}

        {tab === "rates" ? (
          <div className="grid max-w-4xl grid-cols-1 items-start gap-4 lg:grid-cols-2">
            <OwnerRatesPanel boatId={boat.id} rates={boat.rates} canEdit={view.canSeeMoney} />
            <AskMePanel boatId={boat.id} ownerApproval={boat.ownerApproval} instantBook={boat.instantBook} />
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
