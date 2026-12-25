"use client";

import { useState } from "react";
import { SectionNewButton } from "@/shared/admin/components/section-frame/SectionNewButton";
import { RegionSheet } from "./RegionSheet";

/** Regions' gold "New region", in the section's title row (super admins). */
export function NewRegionButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SectionNewButton label="New region" onClick={() => setOpen(true)} />
      {open ? <RegionSheet region={null} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
