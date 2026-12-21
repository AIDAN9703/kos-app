"use client";

import { useState } from "react";
import { SettingsNewButton } from "@/features/settings/components/SettingsTabs";
import { AddOnFormModal } from "./AddOnFormModal";

/**
 * The Add-ons tab's gold "New add-on" (on the tabs' row): opens the add-on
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
      <SettingsNewButton label="New add-on" onClick={() => setOpen(true)} />
      <AddOnFormModal open={open} onOpenChange={setOpen} costs={costs} prices={prices} />
    </>
  );
}
