"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, Plus, Send, Trash2 } from "lucide-react";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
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
import { Textarea } from "@/shared/components/ui/textarea";
import { CHANNELS, type Channel } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import { cn } from "@/shared/lib/utils/general-utils";
import { convertInquiryAction, createTripAction, previewPriceAction } from "../../trip.actions";
import { CHANNEL_LABELS } from "../../trip-presentation";
import type { ComposerVM, PricePreview } from "../../trip-page.types";
import { DollarField, FormSection, MoneyGroup, MoneyRow } from "../trip-page/fields";
import { TripRunnerProvider, useTripRunner } from "../trip-page/TripRunner";
import { ComposerBoat } from "./ComposerBoat";
import { ComposerCustomer } from "./ComposerCustomer";
import {
  boatReady,
  customerInput,
  emptyBoat,
  hasExtras,
  initialDraft,
  nextKey,
  previewInput,
  tripInput,
  type ComposerDraft,
} from "./composer-state";

const NOBODY = "none";
const HOLD_CHOICES = [24, 48, 72, 168];

/**
 * The trip composer: a new trip, or an inquiry turned into one. One page,
 * no wizard: the guest, then each boat (more than one makes a charter
 * party), the price extras, and what the trip is about on the left; on the
 * right the live price (what the save would write: rates, the service fee,
 * the deposit), the rule checks, and Save or Save and send the quote.
 */
export function TripComposer({
  data,
  staff,
}: {
  data: ComposerVM;
  /** Who it can be assigned to (viewers with trip:assign), else empty. */
  staff: { userId: string; name: string }[];
}) {
  return (
    <TripRunnerProvider>
      <ComposerForm data={data} staff={staff} />
    </TripRunnerProvider>
  );
}

function ComposerForm({
  data,
  staff,
}: {
  data: ComposerVM;
  staff: { userId: string; name: string }[];
}) {
  const router = useRouter();
  const run = useTripRunner();
  const [draft, setDraft] = useState<ComposerDraft>(() => initialDraft(data));
  const [preview, setPreview] = useState<{ key: string; value: PricePreview } | null>(null);
  // A failed preview, for the input it failed on: the panel says so instead of spinning.
  const [previewError, setPreviewError] = useState<{ key: string; message: string } | null>(null);
  const [send, setSend] = useState({
    email: true,
    sms: false,
    holdHours: data.policy.quoteHoldHours,
  });
  const [busy, setBusy] = useState<"save" | "send" | null>(null);
  const v = data.viewer;
  const converting = data.inquiry !== null;

  const set = (patch: Partial<ComposerDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setBoat = (key: string, patch: Partial<ComposerDraft["boats"][number]>) =>
    setDraft((d) => ({
      ...d,
      boats: d.boats.map((b) => (b.key === key ? { ...b, ...patch } : b)),
    }));

  // The live price, a moment after typing stops.
  const input = useMemo(() => previewInput(draft, v.canSetOwnerPay), [draft, v.canSetOwnerPay]);
  const inputKey = JSON.stringify(input);
  useEffect(() => {
    const body = JSON.parse(inputKey) as typeof input;
    if (body.boats.length === 0) return;
    let live = true;
    const t = setTimeout(() => {
      previewPriceAction(body)
        .then((r) => {
          if (!live) return;
          if (r.success) {
            setPreview({ key: inputKey, value: r.data });
            setPreviewError(null);
          } else setPreviewError({ key: inputKey, message: r.error });
        })
        .catch(() => {
          if (live)
            setPreviewError({
              key: inputKey,
              message: "Couldn't price the trip. Try again in a moment.",
            });
        });
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [inputKey]);

  const ready = draft.boats.filter(boatReady);
  const shown = ready.length > 0 ? (preview?.value ?? null) : null;
  const failed =
    previewError !== null && previewError.key === inputKey ? previewError.message : null;
  const stale = shown !== null && preview?.key !== inputKey && failed === null;
  const boatPreview = (key: string) => {
    const i = ready.findIndex((b) => b.key === key);
    return i >= 0 && shown ? (shown.boats.find((b) => b.index === i) ?? null) : null;
  };

  // A trip with no price at all can be saved and priced later; anything priced must be whole.
  const unpriced =
    shown !== null &&
    ready.every((b, i) =>
      b.priceMode === "hand"
        ? b.charter.trim() === ""
        : !shown.boats.find((x) => x.index === i)?.rate
    ) &&
    !hasExtras(draft);
  const hard = (shown?.warnings ?? []).filter(
    (w) => w.hard && !(unpriced && w.code === "NO_PRICE")
  );
  const soft = (shown?.warnings ?? []).filter((w) => !w.hard);
  const customerOk =
    draft.customer.kind === "known" ||
    (draft.customer.name.trim() !== "" &&
      (draft.customer.email.trim() !== "" || draft.customer.phone.trim() !== ""));
  const canSave =
    customerOk &&
    ready.length === draft.boats.length &&
    ready.length > 0 &&
    hard.length === 0 &&
    !stale &&
    failed === null;
  const known = draft.customer.kind === "known" ? draft.customer : null;
  const hasEmail = known
    ? Boolean(known.email)
    : draft.customer.kind === "new" && draft.customer.email.trim() !== "";
  const canSend =
    canSave && !unpriced && (shown?.totalCents ?? 0) > 0 && ((send.email && hasEmail) || send.sms);

  // "Assigned to: Me" means the viewer: converting, a null would go to the inquiry's assignee.
  const assignPicker = v.canAssign && staff.length > 0;
  async function save(andSend: boolean) {
    setBusy(andSend ? "send" : "save");
    const assigned = {
      ...draft,
      staffUserId: draft.staffUserId ?? (assignPicker ? v.userId : null),
    };
    const trip = (ack: boolean) =>
      tripInput(assigned, {
        canSetOwnerPay: v.canSetOwnerPay,
        priced: !unpriced,
        send: andSend
          ? { email: send.email && hasEmail, sms: send.sms, holdHours: send.holdHours }
          : null,
        acknowledgeWarnings: ack,
      });
    const r = data.inquiry
      ? await run((ack) => convertInquiryAction({ inquiryId: data.inquiry!.id, trip: trip(ack) }), {
          refresh: false,
        })
      : await run((ack) => createTripAction({ customer: customerInput(draft), ...trip(ack) }), {
          refresh: false,
        });
    setBusy(null);
    if (r.ok) router.replace(`${v.basePath}/${r.data.tripId}`);
  }

  const back = converting
    ? `${v.basePath === "/admin/trips" ? "/admin" : "/brokers"}/inquiries/${data.inquiry!.id}`
    : v.basePath === "/admin/trips"
      ? "/admin/trips"
      : "/brokers";

  return (
    <GlassPage>
      <GlassHeader
        back={back}
        eyebrow={converting ? "From an inquiry" : "New trip"}
        title={converting ? `A trip for ${data.inquiry!.customerName}` : "New trip"}
        meta={
          <span>
            {converting
              ? "Price what they asked for and send it: they pay from their trip page."
              : "Build the trip, then save it or send the quote now."}
          </span>
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          <ComposerCustomer
            customer={draft.customer}
            onChange={(customer) => set({ customer })}
            locked={converting}
          />
          {data.inquiry ? <InquiryNote inquiry={data.inquiry} /> : null}

          <GlassPanel
            title={draft.boats.length > 1 ? `Boats · ${draft.boats.length}` : "The trip"}
            className="gap-5"
          >
            {draft.boats.map((b, i) => (
              <ComposerBoat
                key={b.key}
                boat={b}
                index={i}
                count={draft.boats.length}
                preview={boatPreview(b.key)}
                catalog={data.addOns}
                viewer={v}
                onChange={(patch) => setBoat(b.key, patch)}
                onRemove={() => set({ boats: draft.boats.filter((x) => x.key !== b.key) })}
              />
            ))}
            <Button
              type="button"
              variant="glass"
              className="w-full gap-2 border-0"
              onClick={() => {
                const first = draft.boats[0];
                set({
                  boats: [
                    ...draft.boats,
                    emptyBoat({
                      startsAt: first?.startsAt ?? "",
                      endsAt: first?.endsAt ?? "",
                      guests: first?.guests ?? "2",
                    }),
                  ],
                });
              }}
            >
              <Plus className="size-4" />
              Add another boat
            </Button>
          </GlassPanel>

          <GlassPanel title="Extras and discount" className="gap-4">
            {draft.other.map((o) => (
              <div key={o.key} className="grid grid-cols-[1fr_9rem_auto] items-center gap-2">
                <Input
                  value={o.label}
                  onChange={(e) =>
                    set({
                      other: draft.other.map((x) =>
                        x.key === o.key ? { ...x, label: e.target.value } : x
                      ),
                    })
                  }
                  placeholder="What it's for"
                  className="h-9"
                />
                <DollarField
                  value={o.amount}
                  onChange={(amount) =>
                    set({ other: draft.other.map((x) => (x.key === o.key ? { ...x, amount } : x)) })
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-9 text-muted-foreground hover:text-destructive"
                  aria-label="Remove line"
                  onClick={() => set({ other: draft.other.filter((x) => x.key !== o.key) })}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <DollarField
                label="Discount"
                value={draft.discount}
                onChange={(discount) => set({ discount })}
                placeholder="None"
                className="w-full max-w-[14rem]"
                hint={
                  v.maxDiscountBps !== null
                    ? `Up to ${v.maxDiscountBps / 100}% of the price. More needs an admin.`
                    : "Taken off before the service fee."
                }
              />
              <Button
                type="button"
                variant="glass"
                size="sm"
                className="h-8 gap-1.5 border-0 px-3 text-xs"
                onClick={() =>
                  set({ other: [...draft.other, { key: nextKey("other"), label: "", amount: "" }] })
                }
              >
                <Plus className="size-3.5" />
                Another line
              </Button>
            </div>
          </GlassPanel>

          <GlassPanel title="About the trip" className="gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Came in by</Label>
                <Select value={draft.channel} onValueChange={(c) => set({ channel: c as Channel })}>
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CHANNELS.map((c) => (
                      <SelectItem key={c} value={c}>
                        {CHANNEL_LABELS[c]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {draft.channel === "BOATSETTER" || draft.channel === "GETMYBOAT" ? (
                  <p className="text-xs text-muted-foreground">
                    Marketplace trips have no service fee.
                  </p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <Label>Occasion</Label>
                <Input
                  value={draft.occasion}
                  onChange={(e) => set({ occasion: e.target.value })}
                  placeholder="Birthday, bachelorette, sunset cruise"
                />
              </div>
              {assignPicker ? (
                <div className="space-y-1.5">
                  <Label>Assigned to</Label>
                  <Select
                    value={draft.staffUserId ?? NOBODY}
                    onValueChange={(id) => set({ staffUserId: id === NOBODY ? null : id })}
                  >
                    <SelectTrigger className="h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NOBODY}>Me</SelectItem>
                      {staff
                        .filter((s) => s.userId !== v.userId)
                        .map((s) => (
                          <SelectItem key={s.userId} value={s.userId}>
                            {s.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
              <div className="space-y-1.5">
                <Label>Brought by</Label>
                <Select
                  value={draft.broughtByBrokerId ?? NOBODY}
                  onValueChange={(id) => set({ broughtByBrokerId: id === NOBODY ? null : id })}
                >
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NOBODY}>KOS itself</SelectItem>
                    {data.brokers.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <FormSection>
              <div className="space-y-1.5">
                <Label>From the guest</Label>
                <Textarea
                  value={draft.guestNotes}
                  onChange={(e) => set({ guestNotes: e.target.value })}
                  rows={2}
                  className="resize-none"
                  placeholder="What they asked for"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Staff notes</Label>
                <Textarea
                  value={draft.staffNotes}
                  onChange={(e) => set({ staffNotes: e.target.value })}
                  rows={2}
                  className="resize-none"
                  placeholder="Staff only"
                />
              </div>
            </FormSection>
          </GlassPanel>
        </div>

        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-6">
          <GlassPanel
            title={
              <span className="flex items-center gap-2">
                Price
                {stale ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : null}
              </span>
            }
            className="gap-4"
          >
            {failed !== null ? (
              <p className="flex gap-2 rounded-lg bg-destructive-soft px-2.5 py-1.5 text-xs text-foreground">
                <AlertTriangle className="mt-px size-3.5 shrink-0 text-destructive" />
                {failed}
              </p>
            ) : null}
            {shown === null ? (
              failed === null ? (
                <p className="text-sm text-muted-foreground">
                  Pick a boat and a time to see the price.
                </p>
              ) : null
            ) : (
              <PreviewBody
                preview={shown}
                manyBoats={ready.length > 1}
                names={ready.map((b) => b.boat?.name ?? "Boat")}
              />
            )}
            {hard.length > 0 || soft.length > 0 ? (
              <ul className="space-y-1.5 text-xs">
                {hard.map((w) => (
                  <li
                    key={`h-${w.code}-${w.message}`}
                    className="flex gap-2 rounded-lg bg-destructive-soft px-2.5 py-1.5 text-foreground"
                  >
                    <AlertTriangle className="mt-px size-3.5 shrink-0 text-destructive" />
                    {w.message}
                  </li>
                ))}
                {soft.map((w) => (
                  <li
                    key={`s-${w.code}-${w.message}`}
                    className="flex gap-2 rounded-lg bg-warning-soft px-2.5 py-1.5 text-foreground"
                  >
                    <AlertTriangle className="mt-px size-3.5 shrink-0 text-warning" />
                    {w.message}
                  </li>
                ))}
              </ul>
            ) : null}
            {unpriced ? (
              <p className="text-xs text-muted-foreground">
                No price yet: save it and price it from the trip page.
              </p>
            ) : null}
          </GlassPanel>

          <GlassPanel title="Save" className="gap-4">
            <div className="space-y-2 text-sm">
              <label className="flex items-center gap-2.5">
                <Checkbox
                  checked={send.email && hasEmail}
                  onCheckedChange={(c) => setSend((s) => ({ ...s, email: c === true }))}
                  disabled={!hasEmail}
                />
                Email the guest their trip link
              </label>
              <label className="flex items-start gap-2.5">
                <Checkbox
                  checked={send.sms}
                  onCheckedChange={(c) => setSend((s) => ({ ...s, sms: c === true }))}
                  className="mt-0.5"
                />
                <span>
                  Text it too
                  <span className="block text-xs text-muted-foreground">
                    Only if they agreed to texts; otherwise it&apos;s skipped.
                  </span>
                </span>
              </label>
              <Select
                value={String(send.holdHours)}
                onValueChange={(h) => setSend((s) => ({ ...s, holdHours: Number(h) }))}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...new Set([data.policy.quoteHoldHours, ...HOLD_CHOICES])]
                    .sort((a, b) => a - b)
                    .map((h) => (
                      <SelectItem key={h} value={String(h)}>
                        Hold the dates {h < 48 ? `${h} hours` : `${h / 24} days`}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <Button
                className="h-10 gap-2 rounded-full"
                onClick={() => void save(true)}
                disabled={!canSend || busy !== null}
              >
                {busy === "send" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Send className="size-4" />
                )}
                Save and send the quote
              </Button>
              <Button
                variant="glass"
                className="h-10 border-0"
                onClick={() => void save(false)}
                disabled={!canSave || busy !== null}
              >
                {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : null}
                Save, send later
              </Button>
            </div>
            {!customerOk ? (
              <p className="text-xs text-muted-foreground">
                Add the guest&apos;s name and an email or phone, or pick them from the customers on
                file.
              </p>
            ) : null}
          </GlassPanel>
        </div>
      </div>
    </GlassPage>
  );
}

function InquiryNote({ inquiry }: { inquiry: NonNullable<ComposerVM["inquiry"]> }) {
  const asked = [
    inquiry.boatName,
    inquiry.preferredDate ? `on ${inquiry.preferredDate}` : null,
    inquiry.guestCount ? `${inquiry.guestCount} guests` : null,
    inquiry.budgetCents ? `budget ${formatCents(inquiry.budgetCents)}` : null,
  ].filter(Boolean);
  if (asked.length === 0 && !inquiry.message) return null;
  return (
    <GlassPanel title="They asked for" className="gap-2">
      {asked.length > 0 ? <p className="text-sm">{asked.join(" · ")}</p> : null}
      {inquiry.message ? (
        <p className="whitespace-pre-wrap rounded-xl bg-glass-inset px-3 py-2 text-sm text-foreground/90">
          {inquiry.message}
        </p>
      ) : null}
    </GlassPanel>
  );
}

function PreviewBody({
  preview,
  manyBoats,
  names,
}: {
  preview: PricePreview;
  manyBoats: boolean;
  names: string[];
}) {
  const byBoat = (i: number | null) =>
    preview.lines.filter((l) => l.boatIndex === i && l.kind !== "SERVICE_FEE" && l.kind !== "TAX");
  const tripLevel = byBoat(null);
  return (
    <div className="space-y-4 text-sm">
      {preview.boats.map((b) => {
        const lines = byBoat(b.index);
        if (lines.length === 0) return null;
        return (
          <MoneyGroup key={b.index} label={manyBoats ? (names[b.index] ?? b.boatName) : "Charter"}>
            {lines.map((l, i) => (
              <MoneyRow
                key={i}
                label={l.quantity > 1 ? `${l.label} × ${l.quantity}` : l.label}
                value={formatCents(l.amountCents)}
              />
            ))}
          </MoneyGroup>
        );
      })}
      {tripLevel.length > 0 ? (
        <MoneyGroup label="Extras">
          {tripLevel.map((l, i) => (
            <MoneyRow
              key={i}
              label={l.label}
              value={formatCents(l.amountCents)}
              tone={l.kind === "DISCOUNT" ? "success" : undefined}
            />
          ))}
        </MoneyGroup>
      ) : null}
      <MoneyGroup>
        <MoneyRow
          label={`Service fee (${(preview.serviceFeeBps / 100).toFixed(2)}%)`}
          value={formatCents(preview.feeCents)}
          muted
        />
        <MoneyRow label="Total" value={formatCents(preview.totalCents)} strong />
        <MoneyRow
          label={
            preview.depositBps >= 10_000 ? "Paid in full" : `Deposit (${preview.depositBps / 100}%)`
          }
          value={formatCents(
            preview.depositBps >= 10_000 ? preview.totalCents : preview.depositCents
          )}
          muted
        />
      </MoneyGroup>
      {preview.discountOverLimit && preview.canDiscountOverLimit ? (
        <p className={cn("text-xs text-muted-foreground")}>
          The discount is over the {preview.maxDiscountBps / 100}% brokers may give.
        </p>
      ) : null}
    </div>
  );
}
