import { notFound } from "next/navigation";
import { listActiveAddOns } from "@/features/add-ons/add-on.data";
import { getBoatFeedLink, listExternalCalendars } from "@/features/availability/availability.data";
import { getFleetCalendar } from "@/features/availability/fleet-calendar.data";
import { getBoatCatalog } from "@/features/boat-catalog/boat-catalog.data";
import { getBoatPageExtras } from "@/features/boats/boat-page.data";
import { getBoatRatesEditor } from "@/features/boats/boat-rates.data";
import { getBoatDetail } from "@/features/boats/boat.data";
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
import {
  getOwnerAccount,
  listOwnerAccountOptions,
} from "@/features/owner-accounts/owner-accounts.data";
import { getRegionChoices } from "@/features/settings/regions.data";
import { GlassPage } from "@/shared/admin/components/glass";
import { localDate } from "@/shared/domain/local-time";

/**
 * The boat page (PORTALS 9.8): the whole boat on one page, each row saving
 * itself. The header with the owner and this year's figures; To go live
 * while it's hidden; then the calendar, rates and money, booking rules,
 * listing, trips and insurance. `?month=2026-11` picks the calendar's month.
 */
export default async function BoatPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const boat = await getBoatDetail(id);
  if (!boat) notFound();
  const now = new Date();
  const month = boatPageMonth(query.month, localDate(now, boat.timezone));

  const [rates, extras, calendar, calendars, feed, owner, owners, regions, catalog, addOns] =
    await Promise.all([
      getBoatRatesEditor(boat.id),
      getBoatPageExtras(boat.id, boat.timezone),
      getFleetCalendar({ from: month, range: "month", boatIds: [boat.id] }),
      listExternalCalendars(boat.id),
      getBoatFeedLink(boat.id),
      getOwnerAccount(boat.ownerAccountId),
      listOwnerAccountOptions(),
      getRegionChoices(),
      getBoatCatalog(),
      listActiveAddOns(),
    ]);

  const photos = [boat.mainImage, ...(boat.galleryImages ?? [])].filter((p): p is string =>
    Boolean(p)
  );
  const awaitingSetup = !boat.active && boat.listingStatus !== "APPROVED";

  return (
    <GlassPage compact>
      <BoatHero
        boat={{
          id: boat.id,
          title: boat.displayTitle || boat.name,
          name: boat.name,
          photo: photos[0] ?? null,
          active: boat.active,
          awaitingSetup,
          instantBook: boat.instantBook,
          ownerApproval: boat.ownerApproval,
          ownerAccountId: boat.ownerAccountId,
          ownerName: boat.ownerAccountName ?? "No owner",
          ownerIsHouse: boat.ownerIsHouse,
          managedBy: boat.managedBy,
        }}
        paidBy={owner && !owner.isHouse ? paidBy(owner) : null}
        year={extras.year}
        rates={rates}
        owners={owners}
      />

      {boat.active ? null : (
        <GoLivePanel
          boatId={boat.id}
          awaitingSetup={awaitingSetup}
          steps={goLiveSteps(
            {
              photoCount: photos.length,
              ownerIsHouse: boat.ownerIsHouse,
              rates: rates.rates,
              regionId: boat.regionId,
              insuranceExpiry: boat.insuranceExpiry,
            },
            now
          )}
        />
      )}

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
        <div id="calendar" className="min-w-0 scroll-mt-4 xl:col-span-5">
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
        <div id="rates" className="min-w-0 scroll-mt-4 xl:col-span-7">
          <BoatRatesPanel editor={rates} />
        </div>
        <div id="rules" className="min-w-0 scroll-mt-4 xl:col-span-4">
          <BoatRulesPanel
            boatId={boat.id}
            ownerIsHouse={boat.ownerIsHouse}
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
              ownerApproval: boat.ownerApproval,
            }}
          />
        </div>
        <div id="listing" className="min-w-0 scroll-mt-4 xl:col-span-4">
          <BoatListingPanel
            boatId={boat.id}
            catalog={catalog}
            availableAddOns={addOns}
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
              crewRequired: boat.crewRequired ?? true,
              crewIncluded: boat.crewIncluded ?? true,
              dayCharter: boat.dayCharter ?? true,
              termCharter: boat.termCharter ?? false,
              fuelIncluded: boat.fuelIncluded ?? false,
            }}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-4">
          <BoatTripsPanel
            boatId={boat.id}
            boatName={boat.name}
            trips={extras.nextTrips}
            total={extras.nextTripsTotal}
          />
          {/* The panel carries its own #insurance (the owner portal links to it too). */}
          <BoatInsurancePanel
            boatId={boat.id}
            timezone={boat.timezone}
            expiry={boat.insuranceExpiry}
            details={boat.insuranceInfo}
            document={boat.insuranceDocumentUrl}
            now={now}
          />
        </div>
      </div>
    </GlassPage>
  );
}
