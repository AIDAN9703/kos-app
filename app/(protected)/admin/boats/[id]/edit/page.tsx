import { notFound } from "next/navigation";

import { listActiveAddOns } from "@/features/add-ons/add-on.data";
import { getBoatCatalog } from "@/features/boat-catalog/boat-catalog.data";
import { getBoatDetail } from "@/features/boats/boat.data";
import { regionName } from "@/features/boats/boat-presentation";
import { getBoatRatesEditor } from "@/features/boats/boat-rates.data";
import type { UpdateBoatInput } from "@/features/boats/boat.validation";
import AdminAddUpdateBoatForm from "@/features/boats/components/forms/admin-create-edit-boat-form";
import { BookingSettingsForm } from "@/features/boats/components/forms/BookingSettingsForm";
import { RatesEditor } from "@/features/boats/components/forms/RatesEditor";
import { listOwnerAccountOptions } from "@/features/owner-accounts/owner-accounts.data";
import { getRegionChoices } from "@/features/settings/regions.data";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";

/**
 * Editing a boat, in three parts that save on their own: the booking
 * settings (what the booking rules read, checked and logged), the rates
 * (owner net and guest price), and the listing details.
 */
export default async function AdminBoatEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: boatId } = await params;
  const boat = await getBoatDetail(boatId);
  if (!boat) notFound();
  const [ratesEditor, availableAddOns, catalog, owners, regions] = await Promise.all([
    getBoatRatesEditor(boatId),
    listActiveAddOns(),
    getBoatCatalog(),
    listOwnerAccountOptions(),
    getRegionChoices(),
  ]);

  const listing: UpdateBoatInput = {
    name: boat.name,
    displayTitle: boat.displayTitle || null,
    description: boat.description || null,
    category: boat.category,
    featured: boat.featured ?? false,
    featuredOrder: boat.featuredOrder || null,
    ownerNotes: boat.ownerNotes || null,
    make: boat.make || null,
    model: boat.model || null,
    yearBuilt: boat.yearBuilt || null,
    lengthFt: boat.lengthFt,
    bathrooms: boat.bathrooms || null,
    showers: boat.showers || null,
    sleeps: boat.sleeps || null,
    range: boat.range || null,
    features: boat.features || [],
    safetyEquipment: boat.safetyEquipment || null,
    mainImage: boat.mainImage || null,
    galleryImages: boat.galleryImages || [],
    boatAddOns: boat.boatAddOns.map((a) => ({
      id: a.id,
      addOnId: a.addOnId,
      priceCents: a.overridePriceCents,
      costCents: a.overrideCostCents,
      isComplimentary: a.isComplimentary,
      isActive: a.isActive,
    })),
    locationLabel: boat.locationLabel || null,
    // Start from the saved point: saving null would clear the boat's map location.
    locationCoordinates: boat.locationCoordinates,
    availableDestinations: boat.availableDestinations || [],
    dockInfo: boat.dockInfo || null,
    parkingInfo: boat.parkingInfo || null,
    crewRequired: boat.crewRequired ?? true,
    crewIncluded: boat.crewIncluded ?? true,
    dayCharter: boat.dayCharter ?? true,
    termCharter: boat.termCharter ?? false,
    minimumCharterDays: boat.minimumCharterDays || null,
    fuelIncluded: boat.fuelIncluded ?? false,
    rules: boat.rules || null,
    specialInstructions: boat.specialInstructions || null,
    cancellationPolicy: boat.cancellationPolicy || null,
    registrationNumber: boat.registrationNumber || null,
    hullId: boat.hullId || null,
    insuranceInfo: boat.insuranceInfo || null,
  };
  const region = regionName(boat.regionId);
  const awaitingSetup = !boat.active && boat.listingStatus !== "APPROVED";

  return (
    <GlassPage>
      <GlassHeader
        back={`/admin/boats/${boatId}`}
        eyebrow="Edit boat"
        title={boat.displayTitle || boat.name}
        meta={
          <>
            <span className="rounded-full bg-glass-strong px-2.5 py-0.5 font-medium text-foreground/80">
              {boat.active ? "Live" : awaitingSetup ? "Owner listing, not live yet" : "Hidden"}
            </span>
            <span>{region ?? "No region yet"}</span>
            <span>·</span>
            <span>{boat.ownerAccountName}</span>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <GlassPanel title="Booking settings">
          <BookingSettingsForm
            boatId={boatId}
            timezone={boat.timezone}
            awaitingSetup={awaitingSetup}
            regions={regions}
            values={{
              active: boat.active,
              instantBook: boat.instantBook,
              regionId: boat.regionId,
              capacity: boat.capacity,
              markupPercent: boat.markupPercent,
              cleaningFeeCents: boat.cleaningFeeCents,
              minRentalHours: boat.minRentalHours,
              advanceNoticeHours: boat.advanceNoticeHours,
              turnaroundMinutes: boat.turnaroundMinutes,
              operatingStartMinute: boat.operatingStartMinute,
              operatingEndMinute: boat.operatingEndMinute,
              insuranceExpiry: boat.insuranceExpiry,
            }}
          />
        </GlassPanel>
        <GlassPanel title="Rates">
          <RatesEditor editor={ratesEditor} />
        </GlassPanel>
      </div>

      <h2 className="mb-3 mt-8 text-sm font-semibold tracking-tight text-foreground">Listing details</h2>
      <AdminAddUpdateBoatForm
        boat={{ ...listing, ownerAccountId: boat.ownerAccountId }}
        boatId={boatId}
        availableAddOns={availableAddOns}
        catalog={catalog}
        owners={owners}
      />
    </GlassPage>
  );
}
