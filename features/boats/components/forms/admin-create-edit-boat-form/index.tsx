"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import {
  createBoatSchema,
  updateBoatSchema,
  type CreateBoatInput,
  type UpdateBoatInput,
} from "@/features/boats/boat.validation";
import { createBoat, updateBoat } from "@/features/boats/boat.actions";
import { MediaSection } from "./sections/MediaSection";
import { useBoatImages } from "./hooks/useBoatImages";
import { BasicInfoSection } from "./sections/BasicInfoSection";
import { SpecsSection } from "./sections/SpecsSection";
import { FeaturesSection } from "./sections/FeaturesSection";
import { BoatAddOnsSection } from "./sections/BoatAddOnsSection";
import { LocationSection } from "./sections/LocationSection";
import { CharterOptionsSection } from "./sections/CharterOptionsSection";
import { OwnerSection } from "./sections/OwnerSection";
import type { AddOnListItem } from "@/features/add-ons/add-on.types";
import type { CatalogMake } from "@/features/boat-catalog/boat-catalog.types";
import type { OwnerAccountOption } from "@/features/owner-accounts/owner-accounts.types";

interface AdminBoatFormProps {
  /** The boat's listing details, and its owner (shown, changed on the owner's page). */
  boat?: UpdateBoatInput & { ownerAccountId?: string };
  boatId?: string;
  /** Active catalog add-ons, for the per-boat "Add-ons offered" section. */
  availableAddOns?: AddOnListItem[];
  /** Makes and models for the make and model pickers. */
  catalog: CatalogMake[];
  /** Owners for the owner picker; a new boat starts with none, and staff must pick one. */
  owners: OwnerAccountOption[];
}

/**
 * The boat's listing details: what it is, its photos, where it docks, what a
 * charter includes and the add-ons it offers. A new boat is created hidden;
 * its region, rates, margin and going live are set next, in the booking
 * settings and rates on the edit page.
 */
export default function AdminAddUpdateBoatForm({
  boat,
  boatId,
  availableAddOns = [],
  catalog,
  owners,
}: AdminBoatFormProps) {
  const { toast } = useToast();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  const isCreating = !boatId;

  const methods = useForm<CreateBoatInput | UpdateBoatInput>({
    resolver: zodResolver(isCreating ? createBoatSchema : updateBoatSchema),
    defaultValues: boat || {
      name: "",
      category: "PONTOON",
      lengthFt: 1,
      capacity: 1,
      features: ["Standard features"],
      boatAddOns: [],
      featured: false,
      featuredOrder: undefined,
      crewRequired: true,
      crewIncluded: true,
      dayCharter: true,
      termCharter: false,
      fuelIncluded: false,
      ownerAccountId: "",
      ownerNotes: null,
    },
  });

  const { isSubmitting } = methods.formState;

  const { images, updateFormImages, handleUpload, handleReorder, handleDelete } = useBoatImages(methods, {
    mainImage: boat?.mainImage,
    galleryImages: boat?.galleryImages,
  });

  // The server's per-field refusals (a missing owner, say) shown under their fields.
  function showFieldErrors(fieldErrors: Record<string, string[]> | undefined) {
    for (const [name, messages] of Object.entries(fieldErrors ?? {})) {
      methods.setError(name as keyof CreateBoatInput, { message: messages[0] });
    }
  }

  async function onSubmit(data: CreateBoatInput | UpdateBoatInput) {
    setError(null);
    updateFormImages(images);
    if (!boatId) {
      const result = await createBoat(data);
      if (!result.success || !result.data) {
        showFieldErrors(result.fieldErrors);
        setError(result.error ?? "Couldn't create the boat.");
        return;
      }
      toast({ title: "Boat created", description: "Now set its region and rates, then turn it on." });
      router.replace(`/admin/boats/${result.data.id}/edit`);
      return;
    }
    const result = await updateBoat(boatId, data);
    if (!result.success) {
      showFieldErrors(result.fieldErrors);
      setError(result.error ?? "Couldn't save the boat.");
      return;
    }
    toast({ title: "Listing details saved" });
    router.refresh();
  }

  return (
    <FormProvider {...methods}>
      <form onSubmit={methods.handleSubmit(onSubmit)} className="space-y-4">
        <BasicInfoSection />
        <OwnerSection owners={owners} editable={isCreating} />
        <SpecsSection catalog={catalog} isCreating={isCreating} />
        <FeaturesSection />
        <MediaSection
          images={images}
          onUpload={handleUpload}
          onReorder={handleReorder}
          onDelete={handleDelete}
          boatId={boatId}
          boatName={methods.getValues("name") || "boat"}
        />
        <BoatAddOnsSection availableAddOns={availableAddOns} />
        <LocationSection />
        <CharterOptionsSection />

        {error ? (
          <p className="flex items-center gap-2 rounded-xl bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
            <AlertCircle className="size-4 shrink-0" />
            {error}
          </p>
        ) : null}

        <div className="sticky bottom-4 z-10 flex justify-end gap-2">
          <div className="glass-chip flex gap-2 p-1.5 backdrop-blur-xl">
            <Button
              type="button"
              variant="ghost"
              className="rounded-full"
              onClick={() => router.push(boatId ? `/admin/boats/${boatId}` : "/admin/boats")}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting} className="rounded-full px-5 font-semibold">
              {isSubmitting ? <Loader2 className="size-4 animate-spin" /> : boatId ? "Save listing details" : "Create boat"}
            </Button>
          </div>
        </div>
      </form>
    </FormProvider>
  );
}
