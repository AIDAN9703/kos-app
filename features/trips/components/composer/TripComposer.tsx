"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { FreeBoats, useFreeBoats } from "@/features/availability/components/FreeBoats";
import type { FindBoat, SlotQuery } from "@/features/availability/fleet.types";
import { ALREADY_A_GUEST } from "@/features/customers/domain/guest-box";
import type { RegionChoice } from "@/features/settings/settings.types";
import { saveLeadAction } from "@/features/inquiries/inquiries.actions";
import { staffProblemWords } from "@/features/offers/domain/offer-rules";
import {
  assignLock,
  assignOptions,
  staffLabel,
  type AssignChoices,
} from "@/features/pipeline/domain/assign-picker";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassColumns, GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters/SegmentedPills";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";
import { isMarketplace, type BookingSource, type StaffAnswerVia } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn, nextKey } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import { createTripAction, convertInquiryAction, previewPriceAction } from "../../trip.actions";
import { BOOKING_SOURCE_LABELS, sourceChoices } from "../../trip-presentation";
import type { ComposerVM, PricePreview } from "../../trip-page.types";
import { codeWorksWords } from "../shared/code-words";
import { CodeField } from "../shared/CodeField";
import { TogglePill } from "../shared/TogglePill";
import { DollarField } from "../trip-page/fields";
import { TripRunnerProvider, useTripRunner } from "../trip-page/TripRunner";
import { ComposerCustomer } from "./ComposerCustomer";
import { ComposerMoney } from "./ComposerMoney";
import {
  assignDefaultLabel,
  customerReady,
  defaultAssignee,
  hasExtras,
  initialDraft,
  leadInput,
  newBoat,
  pickedFromCard,
  previewInput,
  ownersToAsk,
  readyBoats,
  saveKind,
  saveTripInput,
  sendLabel,
  slotGuests,
  tripBroker,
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
 * quote or saves a draft. The portal is the viewer's basePath (the route's):
 * the broker portal prices, finds boats and saves as a broker, with no
 * code, discount, Assigned to or owner's OK (the team's).
 */
const OWNER_OK_VIAS: { value: StaffAnswerVia; label: string }[] = [
  { value: "PHONE", label: "By phone" },
  { value: "TEXT", label: "By text" },
];

export function TripComposer({
  data,
  assign,
  regions,
}: {
  data: ComposerVM;
  /** Who it can be assigned to (viewers with trip:assign), else null. */
  assign: AssignChoices | null;
  regions: RegionChoice[];
}) {
  return (
    <TripRunnerProvider>
      <ComposerForm data={data} assign={assign} regions={regions} />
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
  assign,
  regions,
}: {
  data: ComposerVM;
  assign: AssignChoices | null;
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
  const [send, setSend] = useState({
    email: true,
    sms: false,
    holdHours: data.policy.quoteHoldHours,
  });
  // "I already have the owner's OK" (PORTALS 7.2.2): By phone or By text, a note if they like.
  const [ownerOk, setOwnerOk] = useState<{ on: boolean; via: StaffAnswerVia; note: string }>({
    on: false,
    via: "PHONE",
    note: "",
  });
  const [busy, setBusy] = useState<"lead" | "send" | "save" | null>(null);
  // A broker's save refused for a guest who isn't their client: said at the guest box.
  const [guestError, setGuestError] = useState<string | null>(null);
  const holdChoices = [...new Set([data.policy.quoteHoldHours, ...HOLD_CHOICES])].sort(
    (a, b) => a - b
  );
  const v = data.viewer;
  const portal = v.basePath === "/admin/trips" ? "admin" : "broker";
  const leadPath = `${v.basePath}/leads`;
  // Codes are for KOS's own guests: every trip saved in the broker portal is a broker's.
  const takesCodes = portal === "admin";
  const converting = data.inquiry !== null;
  // Back to the lead it came from, else the portal's Trips.
  const back = converting
    ? `${leadPath}/${data.inquiry!.id}`
    : portal === "admin"
      ? "/admin/trips"
      : "/brokers";

  const set = (patch: Partial<ComposerDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setBoat = (key: string, patch: Partial<BoatDraft>) =>
    setDraft((d) => ({
      ...d,
      boats: d.boats.map((b) => (b.key === key ? { ...b, ...patch } : b)),
    }));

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
  const { state: freeState, retry: retryFree } = useFreeBoats(findQuery, portal);
  const freeResult =
    freeState.status === "ready" || freeState.status === "loading" ? freeState.result : null;
  const known = useMemo(
    () =>
      new Map<string, FindBoat>(
        [...(freeResult?.free ?? []), ...(freeResult?.busy ?? [])].map((b) => [b.boatId, b])
      ),
    [freeResult]
  );
  const shownDraft: ComposerDraft = {
    ...draft,
    boats: draft.boats.map((b) => ({ ...b, boat: withKnown(b.boat, known.get(b.boat.id)) })),
  };

  // Nobody picked sends null, the server's default (assigneeForNew, which defaultAssignee reads
  // the same): a broker's client's trip or lead goes to their broker, and a trip from a lead
  // keeps the lead's assignee while they may have it. A plain admin can't move a broker's, so
  // their picker reads only and the default goes. A pick of whoever the default is now (the
  // guest changed since) reads as the default.
  const fallback = defaultAssignee(data, draft);
  const lock =
    assign &&
    assignLock(
      fallback,
      assign.movesBrokers,
      saveKind(draft, converting) === "lead" ? "lead" : "trip"
    );
  const sent = lock ? { ...draft, staffUserId: null } : draft;

  // The live price, a moment after typing stops.
  const input = previewInput(draft, v.canSetOwnerPay, sent.staffUserId ?? fallback.userId);
  const inputKey = JSON.stringify(input);
  useEffect(() => {
    const body = JSON.parse(inputKey) as typeof input;
    if (body.boats.length === 0) return;
    let live = true;
    const t = setTimeout(() => {
      previewPriceAction(body, portal)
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
  }, [inputKey, previewAttempt, portal]);

  const ready = readyBoats(draft);
  const shown = ready.length > 0 ? (preview?.value ?? null) : null;
  const failed =
    previewError !== null && previewError.key === inputKey ? previewError.message : null;
  const stale = shown !== null && preview?.key !== inputKey && failed === null;
  const previews = Object.fromEntries(
    ready.map((r, i) => [r.boat.key, shown?.boats.find((b) => b.index === i)])
  );

  // A trip with no price at all can be saved and priced later; anything priced must be whole.
  const unpriced =
    shown !== null &&
    ready.every((r, i) =>
      r.boat.priceMode === "hand"
        ? r.boat.charter.trim() === ""
        : !shown.boats.find((x) => x.index === i)?.rate
    ) &&
    !hasExtras(draft);
  const firstName = draft.customer.name.trim().split(/\s+/)[0] || "the guest";
  // The code's answer, for what's in the box now. One that doesn't work would refuse the whole
  // trip, so it stops the save like any other rule.
  const codeAnswer = stale || failed !== null || !draft.code.trim() ? null : (shown?.offer ?? null);
  const codeProblem =
    codeAnswer && !codeAnswer.ok ? staffProblemWords(codeAnswer, firstName) : null;
  const codeHint = () => {
    if (codeAnswer?.ok) {
      return codeWorksWords(firstName, codeAnswer.savesCents, shown?.offerOpenTo ?? null);
    }
    if (!draft.code.trim()) return "One the guest has. It comes off the charter only.";
    if (draft.boats.length === 0) return "Add a boat to use it: a lead doesn't keep a code.";
    if (ready.length === 0) return "Checked once the trip has a day and a group.";
    return failed !== null ? "Couldn't check it." : "Checking…";
  };
  const hard = (shown?.warnings ?? []).filter(
    (w) => w.hard && !(unpriced && w.code === "NO_PRICE")
  );
  if (codeProblem) hard.push({ code: "OFFER", message: codeProblem, hard: true });
  const soft = (shown?.warnings ?? []).filter((w) => !w.hard);

  const broker = v.canSeeEconomics ? tripBroker(data, sent) : null;
  const where =
    v.canSeeEconomics && shown
      ? whereItGoes(shownDraft, shown, {
          captainEstimateCents: freeResult?.captainEstimateCents ?? null,
          brokerRateBps: broker?.rateBps ?? null,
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
  // A text goes only to a guest on file who agreed to texts (rule 14.1): the send refuses any other.
  const canText = knownCustomer?.canText === true;
  const hasPhone = knownCustomer
    ? Boolean(knownCustomer.phone)
    : draft.customer.kind === "new" && draft.customer.phone.trim() !== "";
  const sendSms = send.sms && canText;
  const canSend =
    canSave && !unpriced && (shown?.totalCents ?? 0) > 0 && ((send.email && hasEmail) || sendSms);
  /** The owners asked with the quote (every owner's boat, not KOS fleet). */
  const asks = ownersToAsk(shown);
  // "Bayview", or a broker's "the owner", inside a sentence.
  const asksWho = asks.length === 1 ? asks[0] : "the owners";
  // Every boat needs its owner's OK, KOS fleet's too, so staff can say they have it already.
  const needsOk = (shown?.boats.length ?? 0) > 0;

  const assignPicker = v.canAssign && assign !== null && assign.admins.length > 0;
  const knownBroker = draft.customer.kind === "known" ? (draft.customer.broker ?? null) : null;
  const assignChoices = assign
    ? assignOptions(assign.admins, knownBroker, assign.movesBrokers).filter(
        (s) => s.userId !== v.userId && s.userId !== fallback.userId
      )
    : [];

  async function saveTrip(andSend: boolean) {
    setBusy(andSend ? "send" : "save");
    const input = (ack: boolean) =>
      saveTripInput(sent, data.inquiry?.id ?? null, {
        canSetOwnerPay: v.canSetOwnerPay,
        priced: !unpriced,
        send: andSend
          ? { email: send.email && hasEmail, sms: sendSms, holdHours: send.holdHours }
          : null,
        ownerOk: ownerOk.on && needsOk ? { via: ownerOk.via, note: ownerOk.note } : null,
        acknowledgeWarnings: ack,
      });
    // "Already a KOS guest" shows at the guest box, not as a toast too.
    const opts = { refresh: false, inlineError: (e: string) => e === ALREADY_A_GUEST };
    const r = data.inquiry
      ? await run((ack) => convertInquiryAction(input(ack)), opts)
      : await run((ack) => createTripAction(input(ack)), opts);
    setBusy(null);
    if (r.ok) router.replace(`${v.basePath}/${r.data.tripId}`);
    else if (r.error === ALREADY_A_GUEST) setGuestError(r.error);
  }

  async function saveLead() {
    setBusy("lead");
    const r = await saveLeadAction(leadInput(sent), portal).catch(() => null);
    setBusy(null);
    if (r?.success && r.data) {
      toast({ title: r.message ?? "Lead saved." });
      // The lead opens in this portal, where the action's href points too.
      router.replace(`${leadPath}/${r.data.inquiryId}`);
      return;
    }
    if (r?.error === ALREADY_A_GUEST) setGuestError(r.error);
    else {
      toast({
        title: "That didn't go through",
        description: r?.error ?? "Couldn't save the lead.",
        variant: "destructive",
      });
    }
  }

  function pick(card: Parameters<typeof pickedFromCard>[0]) {
    if (draft.boats.some((b) => b.boat.id === card.boatId)) return;
    const boat = newBoat(pickedFromCard(card));
    set({
      boats:
        adding || draft.boats.length === 0
          ? [...draft.boats, boat]
          : [...draft.boats.slice(0, -1), boat],
    });
    setAdding(false);
  }

  const goldLabel = kind === "lead" ? "Save lead" : sendLabel(shown, ownerOk.on);
  const goldReady = kind === "lead" ? customerOk : canSend;
  const onGold = () => void (kind === "lead" ? saveLead() : saveTrip(true));
  // Not ready yet, it's a quiet glass button (gold at half strength reads muddy), with the
  // reason under it; while it saves it stays gold, with the spinner.
  const gold = (
    <Button
      variant={goldReady ? "default" : "glass"}
      size="pill"
      className="flex-[1_1_auto]"
      onClick={onGold}
      disabled={!goldReady || busy !== null}
    >
      {busy === "lead" || busy === "send" ? <Loader2 className="animate-spin" /> : null}
      {goldLabel}
    </Button>
  );

  /** Why the gold button can't go yet, under it (the rule checks and "No price yet" say so above). */
  const notReady = !customerOk
    ? `Add the guest's name and an email or phone, or pick ${
        v.ownClientsOnly ? "one of your clients" : "them from the people on file"
      }.`
    : kind === "none"
      ? "Pick a boat to send the quote."
      : kind === "quote" && canSave && !((send.email && hasEmail) || sendSms)
        ? canText
          ? "Pick Email or Text to send it."
          : hasEmail
            ? "Pick Email to send it."
            : `Add ${firstName}'s email to send it: they haven't agreed to texts.`
        : null;

  const price = (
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
      broker={broker && { name: broker.name, rateBps: broker.rateBps }}
    >
      {kind !== "lead" ? (
        <>
          <Field
            label={`Send to ${firstName} by`}
            hint={
              canText ? undefined : hasPhone ? "They haven't agreed to texts." : "No phone on file."
            }
          >
            <div
              role="group"
              aria-label={`Send to ${firstName} by`}
              className="flex flex-wrap gap-2"
            >
              <TogglePill
                on={send.email && hasEmail}
                disabled={!hasEmail}
                onClick={() => setSend((s) => ({ ...s, email: !s.email }))}
              >
                Email
              </TogglePill>
              <TogglePill
                on={sendSms}
                disabled={!canText}
                onClick={() => setSend((s) => ({ ...s, sms: !s.sms }))}
              >
                Text
              </TogglePill>
            </div>
          </Field>
          <Field label="Hold the date for">
            {/* A phone scrolls the pills in their own track, not the page, fading where it's cut. */}
            <SegmentedPills
              label="Hold the date for"
              size="sm"
              options={holdChoices.map((h) => ({
                value: String(h),
                label: h < 48 ? `${h} hours` : `${h / 24} days`,
              }))}
              value={String(send.holdHours)}
              onChange={(h) => setSend((s) => ({ ...s, holdHours: Number(h) }))}
            />
          </Field>
          {needsOk ? (
            <div className="flex flex-col gap-3">
              {/* Recording the owner's yes is the team's (trip:confirm). */}
              {v.canConfirm ? (
                <label className="flex items-center gap-2.5 text-sm font-medium text-foreground">
                  <Checkbox
                    checked={ownerOk.on}
                    onCheckedChange={(c) => setOwnerOk((o) => ({ ...o, on: c === true }))}
                  />
                  I already have the owner&apos;s OK
                </label>
              ) : null}
              {ownerOk.on ? (
                <>
                  <SegmentedPills
                    label="How the owner said yes"
                    size="sm"
                    options={OWNER_OK_VIAS}
                    value={ownerOk.via}
                    onChange={(via) => setOwnerOk((o) => ({ ...o, via }))}
                    className="self-start"
                  />
                  <Field label="Note" htmlFor="owner-ok-note" optional>
                    <Input
                      id="owner-ok-note"
                      value={ownerOk.note}
                      onChange={(e) => setOwnerOk((o) => ({ ...o, note: e.target.value }))}
                      placeholder="Rob said yes at 11:05 AM"
                      maxLength={1000}
                    />
                  </Field>
                </>
              ) : (
                <p className="text-[13px] leading-relaxed text-muted-foreground">
                  {asks.length > 0
                    ? `${firstName} gets the quote now, and ${asksWho} ${asks.length === 1 ? "is" : "are"} asked with it. KOS confirms the booking once they say yes.`
                    : `${firstName} gets the quote now. The boat's owner isn't set up: call them and record their OK on the trip.`}
                </p>
              )}
            </div>
          ) : null}
        </>
      ) : null}
      {/* Below xl the bottom bar carries the gold button: one on screen (a lead has nothing
          else here, so the row goes too; the reason under it stays). */}
      <div className={cn("flex flex-col gap-2", kind === "lead" && !notReady && "hidden xl:flex")}>
        <div className={cn("flex flex-wrap gap-2.5", kind === "lead" && "hidden xl:flex")}>
          <div className="hidden xl:contents">{gold}</div>
          {kind !== "lead" ? (
            <Button
              variant="glass"
              size="pill"
              onClick={() => void saveTrip(false)}
              disabled={!canSave || busy !== null}
            >
              {busy === "save" ? <Loader2 className="animate-spin" /> : null}
              Save draft
            </Button>
          ) : null}
        </div>
        {notReady ? <p className="text-xs text-muted-foreground">{notReady}</p> : null}
      </div>
    </ComposerMoney>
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
              <Link
                href={back}
                className="font-medium text-foreground/85 underline-offset-4 hover:underline"
              >
                the lead
              </Link>
            </span>
          ) : undefined
        }
      />
      {/* The price rail stays in view from xl, scrolling inside when it's taller than the screen. */}
      <GlassColumns
        side={
          <div id="price" className="flex min-w-0 flex-col gap-5">
            {price}
          </div>
        }
        sideLabel="Price and money"
        sticky
      >
        <ComposerCustomer
          customer={draft.customer}
          onChange={(customer) => {
            setGuestError(null);
            set({ customer });
          }}
          locked={converting}
          ownClientsOnly={v.ownClientsOnly}
          showBroker={v.canAssign}
          error={guestError}
        />
        <WhenAndWho
          slot={draft.slot}
          onChange={(patch) => set({ slot: { ...draft.slot, ...patch } })}
          regions={regions}
        />

        <GlassPanel
          title="Free boats"
          aside={
            adding ? (
              <span className="text-[13px] text-muted-foreground">Pick the next boat</span>
            ) : null
          }
        >
          <FreeBoats
            state={freeState}
            onRetry={retryFree}
            layout="cards"
            limit={9}
            action={{ kind: "pick", picked: draft.boats.map((b) => b.boat.id), onPick: pick }}
            onTry={(startMinute) => set({ slot: { ...draft.slot, startMinute } })}
            idle={<EmptyLine>Pick a day and the group to see the boats free then.</EmptyLine>}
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
              size="pill"
              aria-pressed={adding}
              className="w-full"
              onClick={() => setAdding((a) => !a)}
            >
              <Plus />
              {adding ? "Cancel adding a boat" : "Add a boat"}
            </Button>
          ) : null}
        </GlassPanel>

        <GlassPanel
          title={
            v.canDiscount
              ? "Add-ons and discount"
              : takesCodes
                ? "Add-ons and code"
                : "Add-ons and other lines"
          }
        >
          {data.addOns.length > 0 ? (
            <Field label="Add-ons">
              <div role="group" aria-label="Add-ons" className="flex flex-wrap gap-2">
                {data.addOns.map((a) => {
                  const on = draft.addOns.some((x) => x.addOnId === a.id);
                  return (
                    <TogglePill
                      key={a.id}
                      on={on}
                      onClick={() =>
                        set({
                          addOns: on
                            ? draft.addOns.filter((x) => x.addOnId !== a.id)
                            : [
                                ...draft.addOns,
                                {
                                  key: nextKey("addon"),
                                  addOnId: a.id,
                                  label: "",
                                  quantity: "1",
                                  unit: "",
                                },
                              ],
                        })
                      }
                    >
                      {a.name}
                      {a.defaultPriceCents !== null ? (
                        <span className="font-medium text-muted-foreground">
                          {formatCents(a.defaultPriceCents, { showZeroCents: false })}
                        </span>
                      ) : null}
                    </TogglePill>
                  );
                })}
              </div>
            </Field>
          ) : null}
          <Field label="Other lines">
            {draft.other.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {draft.other.map((o) => (
                  <li
                    key={o.key}
                    className="grid grid-cols-[minmax(0,1fr)_8rem_auto] items-start gap-2"
                  >
                    <Input
                      value={o.label}
                      onChange={(e) =>
                        set({
                          other: draft.other.map((x) =>
                            x.key === o.key ? { ...x, label: e.target.value } : x
                          ),
                        })
                      }
                      placeholder="Champagne, a DJ"
                      aria-label="What it's for"
                    />
                    <DollarField
                      value={o.amount}
                      onChange={(amount) =>
                        set({
                          other: draft.other.map((x) => (x.key === o.key ? { ...x, amount } : x)),
                        })
                      }
                    />
                    {/* Centred on the inputs' row, not their error lines. */}
                    <span className="flex h-10 items-center">
                      <Button
                        type="button"
                        variant="glass"
                        size="icon-round"
                        aria-label="Remove line"
                        onClick={() => set({ other: draft.other.filter((x) => x.key !== o.key) })}
                      >
                        <Trash2 />
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            <Button
              type="button"
              variant="glass"
              size="pill-sm"
              className="self-start"
              onClick={() =>
                set({ other: [...draft.other, { key: nextKey("other"), label: "", amount: "" }] })
              }
            >
              <Plus />
              Add a line
            </Button>
          </Field>
          {takesCodes || v.canDiscount ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {takesCodes ? (
                <CodeField
                  id="composer-code"
                  value={draft.code}
                  onChange={(code) => set({ code })}
                  problem={codeProblem}
                  hint={codeHint()}
                />
              ) : null}
              {/* A discount is the team's (rule 13). */}
              {v.canDiscount ? (
                <DollarField
                  id="composer-discount"
                  label="Discount"
                  value={draft.discount}
                  onChange={(discount) => set({ discount })}
                  hint={takesCodes ? "Taken off by hand, on top of any code." : undefined}
                />
              ) : null}
            </div>
          ) : null}
        </GlassPanel>

        <GlassPanel title="About">
          {/* The fields pair up as written. Assigned to, the team's (the broker portal doesn't
              have it), takes a row of its own. */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Source"
              htmlFor="composer-source"
              hint={
                isMarketplace(draft.source) ? "Marketplace trips have no service fee." : undefined
              }
            >
              <Select
                value={draft.source}
                onValueChange={(c) => set({ source: c as BookingSource })}
              >
                <SelectTrigger id="composer-source">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {/* A broker's: the lead's own source, or one that isn't a marketplace. */}
                  {sourceChoices(v.canDiscount, data.prefill.source).map((c) => (
                    <SelectItem key={c} value={c}>
                      {BOOKING_SOURCE_LABELS[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Occasion" htmlFor="composer-occasion" optional>
              <Input
                id="composer-occasion"
                value={draft.occasion}
                onChange={(e) => set({ occasion: e.target.value })}
                placeholder="Birthday, bachelorette"
              />
            </Field>
            {assignPicker ? (
              <Field
                label="Assigned to"
                htmlFor="composer-assigned"
                className="sm:col-span-2"
                hint={lock ?? undefined}
              >
                <Select
                  value={
                    sent.staffUserId === null || sent.staffUserId === fallback.userId
                      ? NOBODY
                      : sent.staffUserId
                  }
                  onValueChange={(id) => set({ staffUserId: id === NOBODY ? null : id })}
                  disabled={lock !== null}
                >
                  <SelectTrigger
                    id="composer-assigned"
                    aria-describedby={lock ? "composer-assigned-message" : undefined}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NOBODY}>{assignDefaultLabel(data, draft)}</SelectItem>
                    {fallback.userId !== v.userId ? (
                      <SelectItem value={v.userId}>Me</SelectItem>
                    ) : null}
                    {assignChoices.map((s) => (
                      <SelectItem key={s.userId} value={s.userId}>
                        {staffLabel(s)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            <Field label="From the guest" htmlFor="composer-guest-notes" optional>
              <Textarea
                id="composer-guest-notes"
                value={draft.guestNotes}
                onChange={(e) => set({ guestNotes: e.target.value })}
                rows={3}
                className="resize-none"
                placeholder="Wants a sunset cruise, bringing a cake"
              />
            </Field>
            <Field
              label="Staff notes"
              htmlFor="composer-staff-notes"
              optional
              hint="Only staff see these."
            >
              <Textarea
                id="composer-staff-notes"
                aria-describedby="composer-staff-notes-message"
                value={draft.staffNotes}
                onChange={(e) => set({ staffNotes: e.target.value })}
                rows={3}
                className="resize-none"
                placeholder="Repeat guest, prefers Captain Rob"
              />
            </Field>
          </div>
        </GlassPanel>
      </GlassColumns>

      {/* Below xl: the total and the gold button ride along the bottom; the total opens the
          price. Opaque, so the fields scrolling under it don't show through. */}
      <div className="glass-panel sticky bottom-3 z-30 mt-5 flex flex-col gap-2.5 bg-glass-surface p-3 xl:hidden">
        <a
          href="#price"
          className="flex h-8 items-center justify-between px-1.5 text-sm font-semibold"
        >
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
