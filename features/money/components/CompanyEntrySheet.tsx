"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DollarField, inputToCents } from "@/features/trips/components/trip-page/fields";
import { SegmentedPills } from "@/shared/admin/filters";
import { FormSheet } from "@/shared/components/FormSheet";
import { Button } from "@/shared/components/ui/button";
import { DatePicker } from "@/shared/components/ui/date-picker";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Switch } from "@/shared/components/ui/switch";
import { monthOf, monthsEndingWith, teamToday } from "@/shared/domain/local-time";
import {
  COMPANY_CATEGORIES,
  type CompanyCategory,
  type CompanyEntryKind,
} from "@/shared/domain/values";
import { localDayWords, monthWords } from "@/shared/domain/when-words";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { formatCents } from "@/shared/money/cents";
import { COMPANY_KIND_WORDS, companyCategoryWords } from "../domain/company-words";
import { addCompanyEntryAction } from "../money.actions";

/** How far back a monthly amount can start. */
const MONTHS_BACK = 24;

const KINDS: { value: CompanyEntryKind; label: string }[] = [
  { value: "INCOME", label: COMPANY_KIND_WORDS.INCOME },
  { value: "EXPENSE", label: COMPANY_KIND_WORDS.EXPENSE },
];

function blank() {
  const today = teamToday(new Date());
  return {
    kind: "EXPENSE" as CompanyEntryKind,
    category: "" as CompanyCategory | "",
    label: "",
    amount: "",
    everyMonth: false,
    day: today,
    month: monthOf(today),
  };
}

/**
 * Add, on Financials' Company panel: other income or overhead, once on a day
 * (today or before) or every month from a month (this one or before). Nothing
 * to approve: it counts as soon as it's added. Nothing on the server stops
 * the same entry being added twice, so the form sends once and stays locked
 * until the answer comes back.
 */
export function CompanyEntrySheet() {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const set = (patch: Partial<ReturnType<typeof blank>>) => setForm((f) => ({ ...f, ...patch }));
  const fieldError = (key: string) => fieldErrors[key]?.[0];
  const amountCents = inputToCents(form.amount);

  function openSheet() {
    setForm(blank());
    setError(null);
    setFieldErrors({});
    setOpen(true);
  }

  async function submit() {
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    setError(null);
    setFieldErrors({});
    const result = await addCompanyEntryAction({
      kind: form.kind,
      category: form.category,
      label: form.label,
      amountCents,
      everyMonth: form.everyMonth,
      on: form.everyMonth ? `${form.month}-01` : form.day,
    }).finally(() => {
      sending.current = false;
      setSaving(false);
    });
    if (!result.success) {
      setError(result.error ?? "That didn't save.");
      setFieldErrors(result.fieldErrors ?? {});
      return;
    }
    const what = `${formatCents(amountCents ?? 0)} ${COMPANY_KIND_WORDS[form.kind].toLowerCase()}`;
    toast({
      title: form.everyMonth
        ? `Added ${what}, every month from ${monthWords(form.month)}.`
        : `Added ${what} on ${localDayWords(form.day, new Date())}.`,
    });
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <Button type="button" size="pill-sm" aria-haspopup="dialog" onClick={openSheet}>
        Add
      </Button>
      <FormSheet
        open={open}
        onOpenChange={(next) => !saving && setOpen(next)}
        title="Add income or overhead"
        description="It counts in the month it's on, or in every month from the one you pick."
        submitLabel="Add"
        savingLabel="Adding…"
        saving={saving}
        submitDisabled={!amountCents}
        error={error}
        onSubmit={() => void submit()}
      >
        <Field label="Kind">
          <SegmentedPills
            label="Kind"
            options={KINDS}
            value={form.kind}
            onChange={(kind) => set({ kind, category: "" })}
            disabled={saving}
          />
        </Field>
        <Field label="Category" htmlFor="company-category" error={fieldError("category")}>
          <Select
            value={form.category}
            onValueChange={(category) => set({ category: category as CompanyCategory })}
            disabled={saving}
          >
            <SelectTrigger
              id="company-category"
              aria-invalid={fieldError("category") ? true : undefined}
            >
              <SelectValue placeholder="Pick a category" />
            </SelectTrigger>
            <SelectContent>
              {COMPANY_CATEGORIES[form.kind].map((category) => (
                <SelectItem key={category} value={category}>
                  {companyCategoryWords(form.kind, category)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="What it is" htmlFor="company-label" error={fieldError("label")}>
          <Input
            id="company-label"
            value={form.label}
            onChange={(e) => set({ label: e.target.value })}
            placeholder="Dock office rent"
            maxLength={120}
            aria-invalid={fieldError("label") ? true : undefined}
            aria-describedby={fieldError("label") ? "company-label-message" : undefined}
            disabled={saving}
          />
        </Field>
        <DollarField
          id="company-amount"
          label="Amount"
          value={form.amount}
          onChange={(amount) => set({ amount })}
        />
        <label className="flex items-center justify-between gap-3 text-sm text-foreground">
          Every month
          <Switch
            checked={form.everyMonth}
            onCheckedChange={(everyMonth) => set({ everyMonth })}
            disabled={saving}
          />
        </label>
        {form.everyMonth ? (
          <Field label="From" htmlFor="company-month">
            <Select value={form.month} onValueChange={(month) => set({ month })} disabled={saving}>
              <SelectTrigger id="company-month">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {monthsEndingWith(monthOf(teamToday(new Date())), MONTHS_BACK)
                  .reverse()
                  .map((month) => (
                    <SelectItem key={month} value={month}>
                      {monthWords(month)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </Field>
        ) : (
          <Field label="Date" htmlFor="company-day" error={fieldError("on")}>
            <DatePicker
              id="company-day"
              value={form.day}
              onChange={(day) => set({ day })}
              invalid={Boolean(fieldError("on"))}
            />
          </Field>
        )}
      </FormSheet>
    </>
  );
}
