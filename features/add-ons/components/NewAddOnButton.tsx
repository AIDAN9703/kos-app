"use client";

import { useState } from "react";
import { SectionNewButton } from "@/shared/admin/components/section-frame/SectionNewButton";
import { AddOnFormModal } from "./AddOnFormModal";

/**
 * Add-ons' gold "New add-on" (in the section's title row): opens the add-on
 * dialog. `costs`: it asks for the cost and vendor (listAddOns' canEditCosts);
 * `prices`: for the guest price (canEditPrices).
 */
export function NewAddOnButton({
  costs = true,
  prices = true,
}: {
  costs?: boolean;
  prices?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SectionNewButton label="New add-on" onClick={() => setOpen(true)} />
      <AddOnFormModal open={open} onOpenChange={setOpen} costs={costs} prices={prices} />
    </>
  );
}
