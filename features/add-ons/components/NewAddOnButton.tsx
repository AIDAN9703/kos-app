"use client";

import { useState } from "react";
import { SettingsNewButton } from "@/features/settings/components/SettingsTabs";
import { AddOnFormModal } from "./AddOnFormModal";

/**
 * The Add-ons tab's gold "New add-on" (on the tabs' row): opens the add-on
 * dialog. `costs`: it asks for the cost and vendor (listAddOns' canEditCosts).
 */
export function NewAddOnButton({ costs = true }: { costs?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SettingsNewButton label="New add-on" onClick={() => setOpen(true)} />
      <AddOnFormModal open={open} onOpenChange={setOpen} costs={costs} />
    </>
  );
}
