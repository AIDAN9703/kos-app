"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  centsToDollarsInput,
  dollarsToCentsInput,
  rateLength,
} from "@/features/boats/boat-presentation";
import type { BoatRatesEditorVM } from "@/features/boats/boat-rates.types";
import { OWNER_APPROVAL_CHOICES } from "@/features/boats/domain/owner-approval";
import { SegmentedPills } from "@/shared/admin/filters";
import { FormSheet } from "@/shared/components/FormSheet";
import { Field, FieldGroup } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { MoneyInput } from "@/shared/components/ui/money-input";
import { Switch } from "@/shared/components/ui/switch";
import type { OwnerApproval } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { formatCents, suggestedNetFromPrice } from "@/shared/money";
import { setBoatOwnerAction } from "../../owner-accounts.actions";
import { OWNER_KIND_LABELS } from "../../owner-accounts.constants";
import type { OwnerAccountKind, OwnerAccountOption } from "../../owner-accounts.types";
import { OwnerAccountPicker } from "../OwnerAccountPicker";

/** The boat the sheet sets the owner of. */
export interface SetOwnerBoat {
  id: string;
  name: string;
  ownerAccountId: string;
  instantBook: boolean;
}

type Who = "existing" | "new";
type PaidBy = "DIRECT_DEPOSIT" | "ZELLE";
type Mode = "correction" | "sale";

const WHO: { value: Who; label: string }[] = [
  { value: "existing", label: "Existing owner" },
  { value: "new", label: "New owner" },
];
const KINDS = (Object.keys(OWNER_KIND_LABELS) as OwnerAccountKind[]).map((k) => ({
  value: k,
  label: OWNER_KIND_LABELS[k],
}));
const PAID_BY: { value: PaidBy; label: string }[] = [
  { value: "DIRECT_DEPOSIT", label: "Direct deposit" },
  { value: "ZELLE", label: "Zelle" },
];
/** The fields that show their own error; any other (a rate's, say) shows under the form. */
const SHOWN = [
  "ownerAccountId",
  "name",
  "contactEmail",
  "contactPhone",
  "paidBy",
  "zelleContact",
  "mode",
  "ownerApproval",
];

const MODES: { value: Mode; label: string }[] = [
  { value: "correction", label: "Filed under the wrong owner" },
  { value: "sale", label: "Sold" },
];

/** Each rate's net to start from: the one it has, else the guest price ÷ (1 + margin), down to the step. */
function startingNets(rates: BoatRatesEditorVM): Record<string, string> {
  return Object.fromEntries(
    rates.rates.map((r) => [
      r.id,
      centsToDollarsInput(
        r.ownerNetCents ??
          (r.guestPriceCents > 0
            ? suggestedNetFromPrice(
                r.guestPriceCents,
                rates.markupPercent,
                rates.priceRoundingCents
              )
            : null)
      ),
    ])
  );
}

/**
 * The Set owner sheet (PORTALS 9.8, 7.1), from the boat page's owner line
 * (the pencil). Pick an existing owner or create one (name, email, phone, how
 * they're paid, Invite to the portal), say why the boat moves when it does,
 * choose Ask before each booking or Pre-approved (required, no default), and
 * check the owner's nets for each rate, suggested from today's guest prices.
 * One save does it all (setBoatOwner); the boat page refreshes.
 */
export function SetOwnerSheet({
  open,
  onOpenChange,
  boat,
  rates,
  owners,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boat: SetOwnerBoat;
  rates: BoatRatesEditorVM;
  owners: OwnerAccountOption[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const currentIsHouse = owners.find((o) => o.id === boat.ownerAccountId)?.isHouse ?? false;

  const [who, setWho] = useState<Who>("existing");
  const [ownerAccountId, setOwnerAccountId] = useState("");
  const [details, setDetails] = useState({
    name: "",
    contactEmail: "",
    contactPhone: "",
    zelleContact: "",
  });
  const [kind, setKind] = useState<OwnerAccountKind>("INDIVIDUAL");
  const [paidBy, setPaidBy] = useState<PaidBy | null>(null);
  const [invite, setInvite] = useState(true);
  const [mode, setMode] = useState<Mode | null>(null);
  const [approval, setApproval] = useState<OwnerApproval | null>(null);
  const [nets, setNets] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);

  // Each opening starts fresh: no owner picked, no approval chosen, nets suggested.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setWho("existing");
      setOwnerAccountId("");
      setDetails({ name: "", contactEmail: "", contactPhone: "", zelleContact: "" });
      setKind("INDIVIDUAL");
      setPaidBy(null);
      setInvite(true);
      // Boats KOS fleet only held were filed under it; any other move is the staff's call.
      setMode(currentIsHouse ? "correction" : null);
      setApproval(null);
      setNets(startingNets(rates));
      setErrors({});
      setError(null);
    }
  }

  const picked = owners.find((o) => o.id === ownerAccountId);
  const toHouse = who === "existing" && Boolean(picked?.isHouse);
  const moving = who === "new" || (ownerAccountId !== "" && ownerAccountId !== boat.ownerAccountId);
  const showNets = !toHouse && rates.rates.length > 0;
  const setDetail = (key: keyof typeof details) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setDetails((d) => ({ ...d, [key]: e.target.value }));
  const fieldError = (key: string) => errors[key]?.[0];

  async function submit() {
    const netCents = showNets
      ? rates.rates.map((r) => ({
          rateId: r.id,
          ownerNetCents: dollarsToCentsInput(nets[r.id] ?? ""),
        }))
      : [];
    const bad = netCents.find((n) => Number.isNaN(n.ownerNetCents));
    if (bad) {
      setErrors({ [`net.${bad.rateId}`]: ["Enter the net in dollars"] });
      return;
    }
    setSaving(true);
    setError(null);
    const result = await setBoatOwnerAction({
      boatId: boat.id,
      ownerAccountId: who === "existing" ? ownerAccountId || "" : null,
      ...(who === "new"
        ? {
            name: details.name,
            contactEmail: details.contactEmail,
            contactPhone: details.contactPhone,
            zelleContact: paidBy === "ZELLE" ? details.zelleContact : null,
            kind,
            paidBy,
            invite,
          }
        : {}),
      mode: moving ? mode : null,
      ownerApproval: toHouse ? "PRE_APPROVED" : (approval ?? undefined),
      nets: netCents,
    });
    setSaving(false);
    if (!result.success) {
      const fields = result.fieldErrors ?? {};
      setErrors(fields);
      const unshown = Object.entries(fields).find(([key]) => !SHOWN.includes(key))?.[1]?.[0];
      setError(
        result.fieldErrors ? (unshown ?? null) : (result.error ?? "Couldn't set the owner.")
      );
      return;
    }
    toast({ title: result.message ?? "Owner set." });
    onOpenChange(false);
    router.refresh();
  }

  return (
    <FormSheet
      open={open}
      onOpenChange={(next) => !saving && onOpenChange(next)}
      title={`Set owner of ${boat.name}`}
      description="Who owns it, whether they're asked before each booking, and their nets."
      submitLabel="Save"
      savingLabel="Saving…"
      saving={saving}
      error={error}
      onSubmit={submit}
      size="lg"
    >
      <FieldGroup>
        <SegmentedPills
          label="Owner"
          options={WHO}
          value={who}
          onChange={setWho}
          className="w-fit"
        />
        {who === "existing" ? (
          <Field label="Owner" error={fieldError("ownerAccountId")}>
            <OwnerAccountPicker
              owners={owners}
              value={ownerAccountId}
              onChange={setOwnerAccountId}
              invalid={Boolean(fieldError("ownerAccountId"))}
            />
          </Field>
        ) : (
          <>
            <Field label="Name" htmlFor="so-name" error={fieldError("name")}>
              <Input
                id="so-name"
                value={details.name}
                onChange={setDetail("name")}
                placeholder="Jane Smith, or Bayview Marine LLC"
                maxLength={120}
                aria-invalid={Boolean(fieldError("name"))}
              />
            </Field>
            <Field label="Type">
              <SegmentedPills
                label="Type"
                options={KINDS}
                value={kind}
                onChange={setKind}
                className="w-fit"
              />
            </Field>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Email" htmlFor="so-email" error={fieldError("contactEmail")}>
                <Input
                  id="so-email"
                  type="email"
                  value={details.contactEmail}
                  onChange={setDetail("contactEmail")}
                  placeholder="jane@example.com"
                  aria-invalid={Boolean(fieldError("contactEmail"))}
                />
              </Field>
              <Field label="Phone" htmlFor="so-phone" error={fieldError("contactPhone")}>
                <Input
                  id="so-phone"
                  type="tel"
                  value={details.contactPhone}
                  onChange={setDetail("contactPhone")}
                  placeholder="+1 305 555 0123"
                  aria-invalid={Boolean(fieldError("contactPhone"))}
                />
              </Field>
            </div>
            <Field
              label="How they're paid"
              error={fieldError("paidBy")}
              hint={
                paidBy === "DIRECT_DEPOSIT"
                  ? "They connect their bank in the owner portal."
                  : undefined
              }
            >
              <SegmentedPills
                label="How they're paid"
                options={PAID_BY}
                value={paidBy}
                onChange={setPaidBy}
                className="w-fit"
              />
            </Field>
            {paidBy === "ZELLE" ? (
              <Field
                label="Their Zelle"
                htmlFor="so-zelle"
                hint="The email or phone their Zelle uses."
                error={fieldError("zelleContact")}
              >
                <Input
                  id="so-zelle"
                  value={details.zelleContact}
                  onChange={setDetail("zelleContact")}
                  placeholder="jane@example.com"
                  maxLength={200}
                  aria-invalid={Boolean(fieldError("zelleContact"))}
                />
              </Field>
            ) : null}
            <label className="flex items-center justify-between gap-3 border-t border-border pt-4">
              <span className="flex flex-col">
                <span className="text-sm font-medium text-foreground">Invite to the portal</span>
                <span className="text-xs text-muted-foreground">
                  We email them an invite to the owner portal.
                </span>
              </span>
              <Switch checked={invite} onCheckedChange={setInvite} />
            </label>
          </>
        )}
      </FieldGroup>

      {moving ? (
        <FieldGroup>
          <Field
            label="Why it moves"
            error={fieldError("mode")}
            hint={
              mode === "sale"
                ? "Its upcoming trips move to the new owner; past trips stay with the old one."
                : mode === "correction"
                  ? "Every trip on it moves to the new owner, past ones too."
                  : undefined
            }
          >
            <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
              <SegmentedPills
                label="Why it moves"
                options={MODES}
                value={mode}
                onChange={setMode}
              />
            </div>
          </Field>
        </FieldGroup>
      ) : null}

      <FieldGroup>
        {toHouse ? (
          <p className="text-sm text-muted-foreground">KOS fleet boats never ask an owner.</p>
        ) : (
          <Field
            label="Owner approval"
            error={fieldError("ownerApproval")}
            hint={boat.instantBook ? "Instant Book is on, so only Pre-approved works." : undefined}
          >
            <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
              <SegmentedPills
                label="Owner approval"
                options={OWNER_APPROVAL_CHOICES}
                value={approval}
                onChange={setApproval}
              />
            </div>
          </Field>
        )}
      </FieldGroup>

      {showNets ? (
        <FieldGroup
          title="Owner's nets"
          description="Suggested as the guest price ÷ (1 + margin), rounded down. A guest price set by hand stays."
          aside={
            <span className="shrink-0 text-xs text-muted-foreground">
              Margin {rates.markupPercent}%
            </span>
          }
        >
          <ul className="-mt-1 flex flex-col">
            {rates.rates.map((r) => {
              const netError = fieldError(`net.${r.id}`);
              return (
                <li
                  key={r.id}
                  className="flex flex-col gap-1 border-b border-border py-2.5 last:border-b-0"
                >
                  <div className="grid grid-cols-[minmax(0,1fr)_auto_7.5rem] items-center gap-3">
                    <span className="min-w-0 truncate text-sm text-foreground">
                      {r.label || rateLength(r.unit, r.quantity)}
                      {r.isActive ? null : <span className="text-muted-foreground"> · off</span>}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      Guest {formatCents(r.guestPriceCents, { showZeroCents: false })}
                    </span>
                    <MoneyInput
                      aria-label={`Owner's net for ${rateLength(r.unit, r.quantity)}`}
                      value={nets[r.id] ?? ""}
                      onChange={(e) => setNets((n) => ({ ...n, [r.id]: e.target.value }))}
                      placeholder="0"
                      aria-invalid={Boolean(netError)}
                      className="text-right"
                    />
                  </div>
                  {netError ? (
                    <p className="text-right text-xs text-destructive">{netError}</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </FieldGroup>
      ) : null}
    </FormSheet>
  );
}
