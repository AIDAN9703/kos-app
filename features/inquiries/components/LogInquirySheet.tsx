"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/shared/components/ui/sheet";
import { Textarea } from "@/shared/components/ui/textarea";
import { CHANNELS, type Channel, type RegionId } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { pickableRegions } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
import type { StaffOption } from "@/features/trips/components/board/AssignedCell";
import { CHANNEL_LABELS } from "@/features/trips/trip-presentation";
import { logInquiryAction } from "../inquiries.actions";
import { inboxSearchParams } from "./inbox-search-params";

/** The ways staff hear from someone: a form or a marketplace email arrives on its own. */
const LOGGED_CHANNELS = CHANNELS.filter((c) => c !== "WEBSITE");

const EMPTY = {
  name: "",
  email: "",
  phone: "",
  socialHandle: "",
  message: "",
  preferredDate: "",
  guestCount: "",
  occasion: "",
  budget: "",
};
type TextField = keyof typeof EMPTY;

/** Opens the "Log a lead" sheet (?log=true). */
export function LogInquiryButton() {
  const [, setFilters] = useQueryStates(inboxSearchParams);
  return (
    <Button
      className="h-9 gap-1.5 rounded-full px-4 font-semibold"
      onClick={() => setFilters({ log: true }, { shallow: true })}
    >
      <Plus className="h-3.5 w-3.5" />
      Log a lead
    </Button>
  );
}

/**
 * Log a call, a text, a DM or a walk-in as a lead (rule 5.1), from the
 * right-hand sheet. It's yours unless an admin picks someone else. The guest
 * gets the usual "we got your question" email unless you say you've already
 * replied. Opens the new lead when saved.
 */
export function LogInquirySheet({
  basePath,
  staff,
  viewerId,
  regions,
}: {
  basePath: string;
  /** Admins may log it for someone else; empty for brokers. */
  staff: StaffOption[];
  viewerId: string;
  /** The region list; the sheet offers the active ones. */
  regions: RegionChoice[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [{ log }, setFilters] = useQueryStates(inboxSearchParams);
  const [values, setValues] = useState(EMPTY);
  const [channel, setChannel] = useState<Channel>("PHONE");
  const [regionId, setRegionId] = useState<RegionId | null>(null);
  const [assigned, setAssigned] = useState<string>(viewerId);
  const [alreadyReplied, setAlreadyReplied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const reset = () => {
    setValues(EMPTY);
    setChannel("PHONE");
    setRegionId(null);
    setAssigned(viewerId);
    setAlreadyReplied(false);
    setError(null);
    setFieldErrors({});
  };
  const close = () => {
    void setFilters({ log: null }, { shallow: true });
    reset();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const guests = values.guestCount.trim();
    const budget = values.budget.replace(/[$,\s]/g, "");
    if (guests && !/^\d+$/.test(guests)) {
      setFieldErrors({ guestCount: ["Enter a whole number."] });
      return;
    }
    if (budget && !/^\d+(\.\d{1,2})?$/.test(budget)) {
      setFieldErrors({ budgetCents: ["Enter an amount in dollars."] });
      return;
    }
    setSaving(true);
    setError(null);
    setFieldErrors({});
    const result = await logInquiryAction({
      name: values.name,
      email: values.email,
      phone: values.phone,
      socialHandle: values.socialHandle,
      channel,
      message: values.message,
      regionId,
      preferredDate: values.preferredDate || null,
      guestCount: guests ? Number(guests) : null,
      occasion: values.occasion,
      budgetCents: budget ? Math.round(Number(budget) * 100) : null,
      staffUserId: staff.length > 0 ? assigned : null,
      alreadyReplied,
    });
    setSaving(false);
    if (!result.success || !result.data) {
      setError(result.error ?? "Couldn't log the lead.");
      setFieldErrors(result.fieldErrors ?? {});
      return;
    }
    toast({ title: "Lead logged" });
    const { inquiryId } = result.data;
    reset();
    router.push(`${basePath}/${inquiryId}`);
  };

  const field = (
    key: TextField,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
    errorKey: string = key
  ) => {
    const message = fieldErrors[errorKey]?.[0];
    return (
      <div className="space-y-1.5">
        <Label htmlFor={`log-inquiry-${key}`} className="text-xs font-medium text-muted-foreground">
          {label}
        </Label>
        <Input
          id={`log-inquiry-${key}`}
          value={values[key]}
          onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
          aria-invalid={message ? true : undefined}
          className={cn(message && "border-destructive")}
          disabled={saving}
          autoComplete="off"
          {...props}
        />
        {message ? <p className="text-xs text-destructive">{message}</p> : null}
      </div>
    );
  };

  return (
    <Sheet open={log === true} onOpenChange={(next) => (next ? void setFilters({ log: true }) : close())}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 bg-card p-0 sm:max-w-md">
        <SheetHeader className="border-b border-border px-6 py-5 text-left">
          <SheetTitle>Log a lead</SheetTitle>
          <SheetDescription>A call, a text, a DM or a walk-in. Website forms and marketplace emails arrive on their own.</SheetDescription>
        </SheetHeader>

        <form id="log-inquiry-form" onSubmit={submit} className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {field("name", "Name", { required: true, autoFocus: true })}
          <div className="grid gap-3 sm:grid-cols-2">
            {field("email", "Email", { type: "email" })}
            {field("phone", "Phone", { type: "tel", placeholder: "+1 305 555 0123" })}
          </div>
          {field("socialHandle", "Instagram or WhatsApp handle")}

          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">How they reached us</Label>
            <Select value={channel} onValueChange={(v) => setChannel(v as Channel)} disabled={saving}>
              <SelectTrigger className="h-10 rounded-xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LOGGED_CHANNELS.map((c) => (
                  <SelectItem key={c} value={c}>
                    {CHANNEL_LABELS[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="log-inquiry-message" className="text-xs font-medium text-muted-foreground">
              What they asked
            </Label>
            <Textarea
              id="log-inquiry-message"
              value={values.message}
              onChange={(e) => setValues((v) => ({ ...v, message: e.target.value }))}
              placeholder="Boat, plans, anything they said"
              rows={4}
              className="resize-none rounded-xl"
              disabled={saving}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {field("preferredDate", "Date", { type: "date" })}
            {field("guestCount", "Guests", { inputMode: "numeric", placeholder: "8" })}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {field("occasion", "Occasion", { placeholder: "Birthday" })}
            {field("budget", "Budget ($)", { inputMode: "decimal", placeholder: "2,000" }, "budgetCents")}
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">Region</Label>
            <Select
              value={regionId ?? "none"}
              onValueChange={(v) => setRegionId(v === "none" ? null : (v as RegionId))}
              disabled={saving}
            >
              <SelectTrigger className="h-10 rounded-xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not sure yet</SelectItem>
                {pickableRegions(regions, regionId).map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {staff.length > 0 ? (
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">Assigned to</Label>
              <Select value={assigned} onValueChange={setAssigned} disabled={saving}>
                <SelectTrigger className="h-10 rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {staff.map((s) => (
                    <SelectItem key={s.userId} value={s.userId}>
                      {s.name}
                      {s.userId === viewerId ? " (you)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <label className="flex items-start gap-3 text-sm text-foreground">
            <Checkbox
              checked={alreadyReplied}
              onCheckedChange={(v) => setAlreadyReplied(v === true)}
              disabled={saving}
              className="mt-0.5"
            />
            <span>
              I&apos;ve already replied
              <span className="block text-xs text-muted-foreground">
                No &quot;we got your question&quot; email, and no reply reminder.
              </span>
            </span>
          </label>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </form>

        <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
          <Button type="button" variant="ghost" onClick={close} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="log-inquiry-form" disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : null}
            {saving ? "Saving…" : "Log lead"}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
