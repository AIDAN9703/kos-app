"use client";

import { useState } from "react";
import { FormSheet } from "@/shared/components/FormSheet";
import { SegmentedPills } from "@/shared/admin/filters";
import { SectionNewButton } from "@/shared/admin/components/section-frame/SectionNewButton";
import { useFileForm } from "./use-file-form";
import { usePersonForm } from "./use-person-form";

type Way = "person" | "file";

const WAYS: { value: Way; label: string }[] = [
  { value: "person", label: "Single contact" },
  { value: "file", label: "Import file" },
];

/** The sheet itself: one of the two forms, or what the file did once it's finished. */
function AddPeople({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [way, setWay] = useState<Way>("person");
  const file = useFileForm();
  const person = usePersonForm({ onAdded: onClose });
  const form = way === "file" ? file : person;

  return (
    <FormSheet
      open={open}
      // It can't be closed while it's working: the browser is what sends a file's batches.
      onOpenChange={(o) => !o && !form.saving && onClose()}
      title="Add contacts"
      description={form.done ? undefined : form.description}
      submitLabel={form.submitLabel}
      savingLabel={form.savingLabel}
      saving={form.saving}
      submitDisabled={form.submitDisabled}
      hideSubmit={Boolean(form.done)}
      error={form.error}
      notice={form.notice}
      noValidate
      onSubmit={form.submit}
    >
      {form.done || (
        <>
          <SegmentedPills
            label="Add contacts from"
            options={WAYS}
            value={way}
            onChange={setWay}
            disabled={form.locked}
          />
          {form.fields}
        </>
      )}
    </FormSheet>
  );
}

/**
 * Mailing list's gold Add contacts (rule 14.2), in the title row: a single
 * contact by hand, or a file. Nobody is asked how or when they agreed, and
 * nobody who unsubscribed is signed up again. Each opening starts fresh.
 */
export function AddPeopleSheet() {
  const [open, setOpen] = useState(false);
  const [visit, setVisit] = useState(0);
  return (
    <>
      <SectionNewButton
        label="Add contacts"
        onClick={() => {
          setVisit((v) => v + 1);
          setOpen(true);
        }}
      />
      <AddPeople key={visit} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
