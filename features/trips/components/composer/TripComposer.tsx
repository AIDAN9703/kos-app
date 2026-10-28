"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Loader2, Plus, Trash2 } from "lucide-react";
import { FreeBoats, useFreeBoats } from "@/features/availability/components/FreeBoats";
import type { FindBoat, SlotQuery } from "@/features/availability/fleet.types";
import type { RegionChoice } from "@/features/settings/settings.types";
import { saveLeadAction } from "@/features/inquiries/inquiries.actions";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters/SegmentedPills";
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
import { CHANNELS, type Channel, type StaffAnswerVia } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { formatBps, formatCents } from "@/shared/money/cents";
import { cn } from "@/shared/lib/utils/general-utils";
import { createTripAction, convertInquiryAction, previewPriceAction } from "../../trip.actions";
import { CHANNEL_LABELS } from "../../trip-presentation";
import type { ComposerVM, PricePreview } from "../../trip-page.types";
import { DollarField } from "../trip-page/fields";
import { TripRunnerProvider, useTripRunner } from "../trip-page/TripRunner";
import { ComposerCustomer } from "./ComposerCustomer";
import { ComposerMoney } from "./ComposerMoney";
import {
  customerInput,
  customerReady,
  hasExtras,
  initialDraft,
  leadInput,
  newBoat,
  nextKey,
  pickedFromCard,
  previewInput,
  ownersToAsk,
  readyBoats,
  saveKind,
  sendLabel,
  slotGuests,
  tripInput,
  whereItGoes,
  type BoatDraft,
  type ComposerDraft,
  type PickedBoat,
} from "./composer-state";
import { PickedBoats } from "./PickedBoats";
import { WhenAndWho } from "./WhenAndWho";

const NOBODY = "none";
const HOLD_CHOICES = [24, 48, 72, 168];

/**
 * The New trip or lead door (PORTALS 9.4): the guest, when and who, Free
 * boats for that slot (more than one boat makes a charter party), add-ons and
 * discount, and what the trip is about on the left; on the right the live
 * price and, for admins, where the money goes, with the amber line when KOS
 * keeps is under 8%. With no boat it saves a lead; with one, it sends the
 * quote or saves a draft.
 */
const OWNER_OK_VIAS: { value: StaffAnswerVia; label: string }[] = [
  { value: "PHONE", label: "By phone" },
  { value: "TEXT", label: "By text" },
];

export function TripComposer({
  data,
  staff,
  regions,
}: {
  data: ComposerVM;
  /** Who it can be assigned to (viewers with trip:assign), else empty. */
  staff: { userId: string; name: string }[];
  regions: RegionChoice[];
}) {
  return (
    <TripRunnerProvider>
      <ComposerForm data={data} staff={staff} regions={regions} />
    </TripRunnerProvider>
  );
}

/** A picked boat with what the free-boats answer knows about it (a prefilled boat starts bare). */
function withKnown(boat: PickedBoat, known: FindBoat | undefined): PickedBoat {
  if (!known) return boat;
  return {
    ...boat,
    model: boat.model ?? known.model,
    image: boat.image ?? known.image,
    ownerName: boat.ownerName ?? known.ownerName,
    ownerIsHouse: boat.ownerIsHouse ?? known.ownerIsHouse,
    approval: boat.approval ?? known.approval,
  };
}

function ComposerForm({
  data,
  staff,
  regions,
}: {
  data: ComposerVM;
  staff: { userId: string; name: string }[];
  regions: RegionChoice[];
}) {
  const router = useRouter();
  const run = useTripRunner();
  const { toast } = useToast();
  const [draft, setDraft] = useState<ComposerDraft>(() => initialDraft(data));
  const [adding, setAdding] = useState(false);
  const [preview, setPreview] = useState<{ key: string; value: PricePreview } | null>(null);
  // A failed preview, for the input it failed on: the panel says so instead of spinning.
  const [previewError, setPreviewError] = useState<{ key: string; message: string } | null>(null);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [send, setSend] = useState({ email: true, sms: false, holdHours: data.policy.quoteHoldHours });
  // "I already have the owner's OK" (PORTALS 7.2.2): By phone or By text, a note if they like.
  const [ownerOk, setOwnerOk] = useState<{ on: boolean; via: StaffAnswerVia; note: string }>({
    on: false,
    via: "PHONE",
    note: "",
  });
  const [busy, setBusy] = useState<"lead" | "send" | "save" | null>(null);
  const v = data.viewer;
  const converting = data.inquiry !== null;

  const set = (patch: Partial<ComposerDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setBoat = (key: string, patch: Partial<BoatDraft>) =>
    setDraft((d) => ({ ...d, boats: d.boats.map((b) => (b.key === key ? { ...b, ...patch } : b)) }));

  // Free boats for the slot.
  const guests = slotGuests(draft);
  const findQuery: SlotQuery | null =
    draft.slot.date && guests
      ? {
          date: draft.slot.date,
          startMinute: draft.slot.startMinute,
          length: draft.slot.length,
          guests,
          regionId: draft.slot.regionId,
        }
      : null;
  const { state: freeState, retry: retryFree } = useFreeBoats(findQuery);
  const freeResult =
    freeState.status === "ready" || freeState.status === "loading" ? freeState.result : null;
  const known = useMemo(
    () => new Map<string, FindBoat>([...(freeResult?.free ?? []), ...(freeResult?.busy ?? [])].map((b) => [b.boatId, b])),
    [freeResult]
  );
  const shownDraft: ComposerDraft = {
    ...draft,
    boats: draft.boats.map((b) => ({ ...b, boat: withKnown(b.boat, known.get(b.boat.id)) })),
  };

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
          if (live) setPreviewError({ key: inputKey, message: "Couldn't price the trip. Try again in a moment." });
        });
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [inputKey, previewAttempt]);

  const ready = readyBoats(draft);
  const shown = ready.length > 0 ? (preview?.value ?? null) : null;
  const failed = previewError !== null && previewError.key === inputKey ? previewError.message : null;
  const stale = shown !== null && preview?.key !== inputKey && failed === null;
  const previews = Object.fromEntries(
    ready.map((r, i) => [r.boat.key, shown?.boats.find((b) => b.index === i)])
  );

  // A trip with no price at all can be saved and priced later; anything priced must be whole.
  const unpriced =
    shown !== null &&
    ready.every((r, i) =>
      r.boat.priceMode === "hand" ? r.boat.charter.trim() === "" : !shown.boats.find((x) => x.index === i)?.rate
    ) &&
    !hasExtras(draft);
  const hard = (shown?.warnings ?? []).filter((w) => w.hard && !(unpriced && w.code === "NO_PRICE"));
  const soft = (shown?.warnings ?? []).filter((w) => !w.hard);

  const broker = draft.broughtByBrokerId ? (data.brokers.find((b) => b.id === draft.broughtByBrokerId) ?? null) : null;
  const where =
    v.canSeeEconomics && shown
      ? whereItGoes(shownDraft, shown, {
          captainEstimateCents: freeResult?.captainEstimateCents ?? null,
          broughtRateBps: broker?.defaultCommissionBps ?? null,
        })
      : null;

  const customerOk = customerReady(draft);
  const kind = saveKind(draft, converting);
  const canSave =
    customerOk &&
    ready.length === draft.boats.length &&
    ready.length > 0 &&
    hard.length === 0 &&
    !stale &&
    failed === null;
  const knownCustomer = draft.customer.kind === "known" ? draft.customer : null;
  const hasEmail = knownCustomer
    ? Boolean(knownCustomer.email)
    : draft.customer.kind === "new" && draft.customer.email.trim() !== "";
  const canSend =
    canSave && !unpriced && (shown?.totalCents ?? 0) > 0 && ((send.email && hasEmail) || send.sms);
  const firstName = draft.customer.name.trim().split(/\s+/)[0] || "the guest";
  /** The owners asked before the quote goes (Ask boats). */
  const asks = ownersToAsk(shown);

  // "Assigned to: Me" means the viewer: converting, a null would go to the lead's assignee.
  const assignPicker = v.canAssign && staff.length > 0;
  const assigned = { ...draft, staffUserId: draft.staffUserId ?? (assignPicker ? v.userId : null) };

  async function saveTrip(andSend: boolean) {
    setBusy(andSend ? "send" : "save");
    const trip = (ack: boolean) =>
      tripInput(assigned, {
        canSetOwnerPay: v.canSetOwnerPay,
        priced: !unpriced,
        send: andSend ? { email: send.email && hasEmail, sms: send.sms, holdHours: send.holdHours } : null,
        ownerOk: ownerOk.on && asks.length > 0 ? { via: ownerOk.via, note: ownerOk.note } : null,
        acknowledgeWarnings: ack,
      });
    const r = data.inquiry
      ? await run((ack) => convertInquiryAction({ inquiryId: data.inquiry!.id, trip: trip(ack) }), { refresh: false })
      : await run((ack) => createTripAction({ customer: customerInput(draft), ...trip(ack) }), { refresh: false });
    setBusy(null);
    if (r.ok) router.replace(`${v.basePath}/${r.data.tripId}`);
  }

  async function saveLead() {
    setBusy("lead");
    const r = await saveLeadAction(leadInput(assigned)).catch(() => null);
    setBusy(null);
    if (r?.success && r.data) {
      toast({ title: r.message ?? "Lead saved." });
      router.replace(r.data.href);
      return;
    }
    toast({ title: "That didn't go through", description: r?.error ?? "Couldn't save the lead.", variant: "destructive" });
  }

  function pick(card: Parameters<typeof pickedFromCard>[0]) {
    if (draft.boats.some((b) => b.boat.id === card.boatId)) return;
    const boat = newBoat(pickedFromCard(card));
    set({ boats: adding || draft.boats.length === 0 ? [...draft.boats, boat] : [...draft.boats.slice(0, -1), boat] });
    setAdding(false);
  }

  const leadPath = v.basePath === "/admin/trips" ? "/admin/trips/leads" : "/brokers/trips/leads";
  const back = converting ? `${leadPath}/${data.inquiry!.id}` : v.basePath === "/admin/trips" ? "/admin/trips" : "/brokers";
  const goldLabel = kind === "lead" ? "Save lead" : sendLabel(shown, ownerOk.on);
  const goldDisabled = busy !== null || (kind === "lead" ? !customerOk : !canSend);
  const onGold = () => void (kind === "lead" ? saveLead() : saveTrip(true));
  const gold = (
    <Button className="h-12 flex-[1_1_auto] gap-2 rounded-full px-6 text-[15px] font-semibold" onClick={onGold} disabled={goldDisabled}>
      {busy === "lead" || busy === "send" ? <Loader2 className="size-4 animate-spin" /> : null}
      {goldLabel}
    </Button>
  );

  return (
    <GlassPage>
      <GlassHeader
        back={back}
        title="New trip"
        meta={
          converting ? (
            <span>
              From{" "}
              <Link href={back} className="font-medium text-foreground/85 underline-offset-4 hover:underline">
                the lead
              </Link>
            </span>
          ) : undefined
        }
      />
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex min-w-0 flex-col gap-5">
          <ComposerCustomer customer={draft.customer} onChange={(customer) => set({ customer })} locked={converting} />
          <WhenAndWho slot={draft.slot} onChange={(patch) => set({ slot: { ...draft.slot, ...patch } })} regions={regions} />

          <GlassPanel
            title="Free boats"
            aside={
              adding ? (
                <span className="text-[13px] text-muted-foreground">Pick the next boat</span>
              ) : null
            }
            className="gap-4 p-5 md:p-6"
          >
            <FreeBoats
              state={freeState}
              onRetry={retryFree}
              layout="cards"
              limit={9}
              action={{ kind: "pick", picked: draft.boats.map((b) => b.boat.id), onPick: pick }}
              onTry={(startMinute) => set({ slot: { ...draft.slot, startMinute } })}
              idle={<p className="text-sm text-muted-foreground">Pick a day and the group to see the boats free then.</p>}
            />
            <PickedBoats
              boats={shownDraft.boats}
              previews={previews}
              viewer={v}
              onChange={setBoat}
              onRemove={(key) => set({ boats: draft.boats.filter((b) => b.key !== key) })}
            />
            {draft.boats.length > 0 ? (
              <Button
                type="button"
                variant="glass"
                aria-pressed={adding}
                className="h-11 w-full gap-2 rounded-full border-0 font-semibold"
                onClick={() => setAdding((a) => !a)}
              >
                <Plus className="size-4" />
                {adding ? "Cancel adding a boat" : "Add a boat"}
              </Button>
            ) : null}
          </GlassPanel>

          <div className="grid grid-cols-1 gap-5 min-[1400px]:grid-cols-2">
            <GlassPanel title="Add-ons and discount" className="gap-4 p-5 md:p-6">
              {data.addOns.length > 0 ? (
                <div role="group" aria-label="Add-ons" className="flex flex-wrap gap-2">
                  {data.addOns.map((a) => {
                    const on = draft.addOns.some((x) => x.addOnId === a.id);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          set({
                            addOns: on
                              ? draft.addOns.filter((x) => x.addOnId !== a.id)
                              : [...draft.addOns, { key: nextKey("addon"), addOnId: a.id, label: "", quantity: "1", unit: "" }],
                          })
                        }
                        className={cn(
                          "inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold ring-1 ring-inset transition-colors",
                          on
                            ? "bg-primary/20 text-primary-strong ring-primary/40"
                            : "bg-glass-strong text-foreground ring-glass-border hover:bg-glass-inset"
                        )}
                      >
                        {on ? <Check className="size-4" aria-hidden /> : null}
                        {a.name}
                        {a.defaultPriceCents !== null ? ` · ${formatCents(a.defaultPriceCents, { showZeroCents: false })}` : ""}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              {draft.other.map((o) => (
                <div key={o.key} className="grid grid-cols-[minmax(0,1fr)_8rem_auto] items-center gap-2">
                  <Input
                    value={o.label}
                    onChange={(e) =>
                      set({ other: draft.other.map((x) => (x.key === o.key ? { ...x, label: e.target.value } : x)) })
                    }
                    placeholder="What it's for"
                    className="h-10 rounded-full"
                  />
                  <DollarField
                    value={o.amount}
                    onChange={(amount) => set({ other: draft.other.map((x) => (x.key === o.key ? { ...x, amount } : x)) })}
                  />
                  <Button
                    type="button"
                    variant="glass"
                    size="icon"
                    className="size-9 rounded-full border-0 text-muted-foreground hover:text-destructive"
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
                  className="w-full max-w-[12rem]"
                  hint={v.maxDiscountBps !== null ? `Up to ${formatBps(v.maxDiscountBps)}. More needs an admin.` : undefined}
                />
                <Button
                  type="button"
                  variant="glass"
                  className="h-9 gap-1.5 rounded-full border-0 px-4 text-[13px] font-semibold"
                  onClick={() => set({ other: [...draft.other, { key: nextKey("other"), label: "", amount: "" }] })}
                >
                  <Plus className="size-4" />
                  Another line
                </Button>
              </div>
            </GlassPanel>

            <GlassPanel title="About" className="gap-4 p-5 md:p-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Channel</Label>
                  <Select value={draft.channel} onValueChange={(c) => set({ channel: c as Channel })}>
                    <SelectTrigger className="h-10 rounded-full">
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
                    <p className="text-xs text-muted-foreground">Marketplace trips have no service fee.</p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label>Occasion</Label>
                  <Input
                    value={draft.occasion}
                    onChange={(e) => set({ occasion: e.target.value })}
                    placeholder="Birthday, bachelorette"
                    className="h-10 rounded-full"
                  />
                </div>
                {assignPicker ? (
                  <div className="space-y-1.5">
                    <Label>Assigned to</Label>
                    <Select
                      value={draft.staffUserId ?? NOBODY}
                      onValueChange={(id) => set({ staffUserId: id === NOBODY ? null : id })}
                    >
                      <SelectTrigger className="h-10 rounded-full">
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
                    <SelectTrigger className="h-10 rounded-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NOBODY}>KOS</SelectItem>
                      {data.brokers.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {broker && v.canSeeEconomics ? (
                    <p className="px-1 text-xs text-muted-foreground">
                      {broker.isTeam ? "Team broker" : "Outside broker"} ·{" "}
                      {broker.defaultCommissionBps === null
                        ? "no rate set"
                        : `${formatBps(broker.defaultCommissionBps)} of KOS keeps`}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>From the guest</Label>
                <Textarea
                  value={draft.guestNotes}
                  onChange={(e) => set({ guestNotes: e.target.value })}
                  rows={2}
                  className="resize-none rounded-2xl"
                  placeholder="What they asked for"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Staff notes</Label>
                <Textarea
                  value={draft.staffNotes}
                  onChange={(e) => set({ staffNotes: e.target.value })}
                  rows={2}
                  className="resize-none rounded-2xl"
                  placeholder="Staff only"
                />
              </div>
            </GlassPanel>
          </div>
        </div>

        <div id="price" className="min-w-0 lg:sticky lg:top-6">
          <ComposerMoney
            preview={shown}
            stale={stale}
            failed={failed}
            onRetry={() => setPreviewAttempt((n) => n + 1)}
            length={draft.slot.length}
            hard={hard}
            soft={soft}
            unpriced={unpriced}
            where={where}
            broker={broker && v.canSeeEconomics ? { name: broker.name, rateBps: broker.defaultCommissionBps } : null}
          >
            <div className="flex flex-col gap-4">
              {kind !== "lead" ? (
                <>
                  <div role="group" aria-label={`Send to ${firstName} by`} className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-sm font-semibold">Send to {firstName} by</span>
                    <span className="flex gap-5 text-sm">
                      <label className="flex items-center gap-2">
                        <Checkbox
                          checked={send.email && hasEmail}
                          onCheckedChange={(c) => setSend((s) => ({ ...s, email: c === true }))}
                          disabled={!hasEmail}
                        />
                        Email
                      </label>
                      <label className="flex items-center gap-2">
                        <Checkbox checked={send.sms} onCheckedChange={(c) => setSend((s) => ({ ...s, sms: c === true }))} />
                        Text
                      </label>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Label htmlFor="hold" className="text-sm font-semibold">
                      Hold the date for
                    </Label>
                    <Select value={String(send.holdHours)} onValueChange={(h) => setSend((s) => ({ ...s, holdHours: Number(h) }))}>
                      <SelectTrigger id="hold" className="h-10 w-36 rounded-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[...new Set([data.policy.quoteHoldHours, ...HOLD_CHOICES])]
                          .sort((a, b) => a - b)
                          .map((h) => (
                            <SelectItem key={h} value={String(h)}>
                              {h < 48 ? `${h} hours` : `${h / 24} days`}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {send.sms ? (
                    <p className="-mt-2 text-xs text-muted-foreground">A text goes only if they agreed to texts.</p>
                  ) : null}
                  {asks.length > 0 ? (
                    <div className="flex flex-col gap-3">
                      <label className="flex items-center gap-2 text-sm font-semibold">
                        <Checkbox
                          checked={ownerOk.on}
                          onCheckedChange={(c) => setOwnerOk((o) => ({ ...o, on: c === true }))}
                        />
                        I already have the owner&apos;s OK
                      </label>
                      {ownerOk.on ? (
                        <>
                          <SegmentedPills
                            label="How the owner said yes"
                            options={OWNER_OK_VIAS}
                            value={ownerOk.via}
                            onChange={(via) => setOwnerOk((o) => ({ ...o, via }))}
                            className="self-start"
                          />
                          <Input
                            value={ownerOk.note}
                            onChange={(e) => setOwnerOk((o) => ({ ...o, note: e.target.value }))}
                            placeholder="Note (optional): Rob said yes at 11:05 AM"
                            maxLength={1000}
                            className="h-10 rounded-full"
                            aria-label="Note about the owner's OK"
                          />
                        </>
                      ) : (
                        <p className="-mt-1 text-xs text-muted-foreground">
                          {asks.length === 1 ? asks[0] : "The owners"} {asks.length === 1 ? "is" : "are"} asked first. On
                          a yes, {firstName} gets the quote and the hold starts.
                        </p>
                      )}
                    </div>
                  ) : null}
                </>
              ) : null}
              <div className="flex flex-wrap gap-2.5">
                {/* Below lg the bottom bar carries the gold button: one on screen. */}
                <div className="hidden lg:contents">{gold}</div>
                {kind !== "lead" ? (
                  <Button
                    variant="glass"
                    className="h-12 rounded-full border-0 px-6 text-[15px] font-semibold"
                    onClick={() => void saveTrip(false)}
                    disabled={!canSave || busy !== null}
                  >
                    {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : null}
                    Save draft
                  </Button>
                ) : null}
              </div>
              {!customerOk ? (
                <p className="text-xs text-muted-foreground">
                  Add the guest&apos;s name and an email or phone, or pick them from the people on file.
                </p>
              ) : kind === "none" ? (
                <p className="text-xs text-muted-foreground">Pick a boat to send the quote.</p>
              ) : null}
            </div>
          </ComposerMoney>
        </div>
      </div>

      {/* Phones: the total and the gold button ride along the bottom; the total opens the panel. */}
      <div className="sticky bottom-3 z-30 mt-5 flex flex-col gap-2.5 rounded-3xl p-3 glass-panel backdrop-blur-xl lg:hidden">
        <a href="#price" className="flex h-8 items-center justify-between px-1.5 text-sm font-semibold">
          <span>
            <span className="mr-2 font-medium text-muted-foreground">Total</span>
            <span className="tabular-nums">{shown ? formatCents(shown.totalCents) : "—"}</span>
          </span>
          <span className="text-xs font-medium text-muted-foreground">Price and money</span>
        </a>
        <div className="flex">{gold}</div>
      </div>
    </GlassPage>
  );
}
