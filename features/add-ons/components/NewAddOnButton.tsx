"use client";

import { useState } from "react";
import { SettingsNewButton } from "@/features/settings/components/SettingsTabs";
import { AddOnFormModal } from "./AddOnFormModal";

/** The Add-ons tab's gold "New add-on" (on the tabs' row): opens the add-on dialog. */
export function NewAddOnButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SettingsNewButton label="New add-on" onClick={() => setOpen(true)} />
      <AddOnFormModal open={open} onOpenChange={setOpen} />
    </>
  );
}
