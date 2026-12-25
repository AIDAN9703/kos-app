import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { listActiveAddOns } from "@/features/add-ons/add-on.data";
import { getBoatFeedLink, listExternalCalendars } from "@/features/availability/availability.data";
import { getFleetCalendar } from "@/features/availability/fleet-calendar.data";
import { getBoatCatalog } from "@/features/boat-catalog/boat-catalog.data";
import { getBoatPageExtras } from "@/features/boats/boat-page.data";
import { getBoatRatesEditor } from "@/features/boats/boat-rates.data";
import { getBoatDetail, getRegionPoints } from "@/features/boats/boat.data";
import { placeWarning } from "@/features/boats/boat-place";
import { BoatCalendarPanel } from "@/features/boats/components/boat-page/BoatCalendarPanel";
import { BoatHero } from "@/features/boats/components/boat-page/BoatHero";
import { BoatInsurancePanel } from "@/features/boats/components/boat-page/BoatInsurancePanel";
import { BoatListingPanel } from "@/features/boats/components/boat-page/BoatListingPanel";
import { BoatRatesPanel } from "@/features/boats/components/boat-page/BoatRatesPanel";
import { BoatRulesPanel } from "@/features/boats/components/boat-page/BoatRulesPanel";
import { BoatTripsPanel } from "@/features/boats/components/boat-page/BoatTripsPanel";
import { GoLivePanel } from "@/features/boats/components/boat-page/GoLivePanel";
import { boatPageMonth, goLiveSteps } from "@/features/boats/domain/boat-page";
import { paidBy } from "@/features/owner-accounts/components/admin/OwnerFaceHeader";
import { MOVE_BOATS } from "@/features/owner-accounts/domain/staff-access";
import {
  getOwnerAccount,
  listOwnerAccountOptions,
} from "@/features/owner-accounts/owner-accounts.data";
import { getRegionChoices } from "@/features/settings/regions.data";
import { GlassColumns, GlassPage } from "@/shared/admin/components/glass";
import { localDate } from "@/shared/domain/local-time";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { can, requirePage } from "@/shared/lib/utils/auth-utils";

/** The boat's name · Admin: the same read as the page (cached). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const boat = await getBoatDetail(id).catch(() => null);
  return { title: boat ? `${boat.displayTitle || boat.name} · Admin` : "Boat · Admin" };
}

/**
 * The boat page (PORTALS 9.8): the whole boat on one page, each row saving
 * itself. The header with the owner and this year's figures; To go live
 * while it's hidden; then two stacks that never share a row, so a short
 * panel leaves no hole beside a long one: booking it (the calendar, rates
 * and money, booking rules) and, beside that, its next trips, the listing
 * and insurance. `?month=2026-11` picks the calendar's month.
 */
export default async function BoatPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await requirePage(...ADMIN_PAGE_ACCESS.boats);
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const boat = await getBoatDetail(id);
  if (!boat) notFound();
  const now = new Date();
  const month = boatPageMonth(query.month, localDate(now, boat.timezone));

  const [
    rates,
    extras,
    calendar,
    calendars,
    feed,
    owner,
    owners,
    regions,
    regionPoints,
    catalog,
    addOns,
  ] = await Promise.all([
    getBoatRatesEditor(boat.id),
    getBoatPageExtras(boat.id, boat.timezone),
    getFleetCalendar({ from: month, range: "month", boatIds: [boat.id] }),
    listExternalCalendars(boat.id),
    getBoatFeedLink(boat.id),
    getOwnerAccount(boat.ownerAccountId),
    listOwnerAccountOptions(),
    getRegionChoices(),
    getRegionPoints(boat.id, boat.regionId),
    getBoatCatalog(),
    listActiveAddOns(),
  ]);

  const photos = [boat.mainImage, ...(boat.galleryImages ?? [])].filter((p): p is string =>
    Boolean(p)
  );
  const awaitingSetup = !boat.active && boat.listingStatus !== "APPROVED";
  // Moving the boat to another owner is owner:move-boats' (setBoatOwner checks it).
  const canMoveBoats = can(user, MOVE_BOATS);

  return (
    <GlassPage>
      <div className="flex flex-col gap-5">
        <BoatHero
          boat={{
            id: boat.id,
            title: boat.displayTitle || boat.name,
            name: boat.name,
            photo: photos[0] ?? null,
            active: boat.active,
            awaitingSetup,
            instantBook: boat.instantBook,
            ownerAccountId: boat.ownerAccountId,
            ownerName: boat.ownerAccountName ?? "No owner",
            ownerIsHouse: boat.ownerIsHouse,
            managedBy: boat.managedBy,
          }}
          paidBy={owner?.payoutSetup && !owner.isHouse ? paidBy(owner.payoutSetup) : null}
          year={extras.year}
          rates={rates}
          owners={owners}
          canMoveBoats={canMoveBoats}
        />

        {boat.active ? null : (
          <GoLivePanel
            boatId={boat.id}
            awaitingSetup={awaitingSetup}
            hiddenByOwner={extras.hiddenByOwner}
            steps={goLiveSteps(
              {
                photoCount: photos.length,
                ownerIsHouse: boat.ownerIsHouse,
                rates: rates.rates,
                regionId: boat.regionId,
                locationLabel: boat.locationLabel,
                insuranceExpiry: boat.insuranceExpiry,
              },
              now
            )}
          />
        )}

        {/* The anchors (#calendar, #rates, #rules, #listing) are where To go live's links land. */}
        <GlassColumns
          split="7/5"
          side={
            <>
              <BoatTripsPanel
                boatId={boat.id}
                boatName={boat.name}
                trips={extras.nextTrips}
                total={extras.nextTripsTotal}
              />
              <div id="listing" className="scroll-mt-4">
                <BoatListingPanel
                  boatId={boat.id}
                  catalog={catalog}
                  availableAddOns={addOns}
                  addOnCosts={rates.canEditRates}
                  values={{
                    name: boat.name,
                    displayTitle: boat.displayTitle,
                    description: boat.description,
                    category: boat.category,
                    featured: boat.featured ?? false,
                    featuredOrder: boat.featuredOrder,
                    ownerNotes: boat.ownerNotes,
                    make: boat.make,
                    model: boat.model,
                    yearBuilt: boat.yearBuilt,
                    lengthFt: boat.lengthFt,
                    sleeps: boat.sleeps,
                    bathrooms: boat.bathrooms,
                    features: boat.features ?? [],
                    safetyEquipment: boat.safetyEquipment ?? [],
                    photos,
                    addOns: boat.boatAddOns.map((a) => ({
                      id: a.id,
                      addOnId: a.addOnId,
                      priceCents: a.overridePriceCents,
                      costCents: a.overrideCostCents,
                      isComplimentary: a.isComplimentary,
                      isActive: a.isActive,
                    })),
                    addOnNames: boat.boatAddOns.filter((a) => a.isActive).map((a) => a.name),
                    locationLabel: boat.locationLabel,
                    locationCoordinates: boat.locationCoordinates,
                    locationWarning: placeWarning(
                      {
                        locationLabel: boat.locationLabel,
                        regionId: boat.regionId,
                        point: boat.locationCoordinates,
                      },
                      regions,
                      regionPoints
                    ),
                    dockInfo: boat.dockInfo,
                    parkingInfo: boat.parkingInfo,
                    dayCharter: boat.dayCharter ?? true,
                    termCharter: boat.termCharter ?? false,
                    fuelIncluded: boat.fuelIncluded ?? false,
                  }}
                />
              </div>
              {/* The panel carries its own #insurance (the owner portal links to it too). */}
              <BoatInsurancePanel
                boatId={boat.id}
                timezone={boat.timezone}
                expiry={boat.insuranceExpiry}
                details={boat.insuranceInfo}
                document={boat.insuranceDocumentUrl}
                now={now}
              />
            </>
          }
        >
          <div id="calendar" className="scroll-mt-4">
            <BoatCalendarPanel
              boatId={boat.id}
              boatName={boat.displayTitle || boat.name}
              timezone={boat.timezone}
              days={calendar.days}
              items={calendar.rows.find((r) => r.boatId === boat.id)?.items ?? []}
              today={localDate(now, boat.timezone)}
              canBlock={calendar.canBlock}
              calendars={calendars}
              feed={feed}
            />
          </div>
          <div id="rates" className="scroll-mt-4">
            <BoatRatesPanel editor={rates} />
          </div>
          <div id="rules" className="scroll-mt-4">
            <BoatRulesPanel
              boatId={boat.id}
              regions={regions}
              values={{
                regionId: boat.regionId,
                capacity: boat.capacity,
                minRentalHours: boat.minRentalHours,
                advanceNoticeHours: boat.advanceNoticeHours,
                turnaroundMinutes: boat.turnaroundMinutes,
                operatingStartMinute: boat.operatingStartMinute,
                operatingEndMinute: boat.operatingEndMinute,
                instantBook: boat.instantBook,
              }}
            />
          </div>
        </GlassColumns>
      </div>
    </GlassPage>
  );
}
