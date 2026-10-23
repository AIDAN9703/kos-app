import AdminAddUpdateBoatForm from "@/features/boats/components/forms/admin-create-edit-boat-form";
import { listActiveAddOns } from "@/features/add-ons/add-on.data";
import { getBoatCatalog } from "@/features/boat-catalog/boat-catalog.data";
import { listOwnerAccountOptions } from "@/features/owner-accounts/owner-accounts.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";

export default async function AdminCreateBoatPage() {
  const [availableAddOns, catalog, owners] = await Promise.all([
    listActiveAddOns(),
    getBoatCatalog(),
    listOwnerAccountOptions(),
  ]);
  return (
    <GlassPage>
      <GlassHeader
        back="/admin/boats"
        title="New boat"
        meta={<span>It starts hidden. Next you set its region and rates, then turn it on.</span>}
      />
      <AdminAddUpdateBoatForm availableAddOns={availableAddOns} catalog={catalog} owners={owners} />
    </GlassPage>
  );
}
