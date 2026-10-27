"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { centsToDollarsInput, dollarsToCentsInput, rateLength } from "@/features/boats/boat-presentation";
import type { BoatRatesEditorVM } from "@/features/boats/boat-rates.types";
import { OWNER_APPROVAL_CHOICES } from "@/features/boats/domain/owner-approval";
import { SegmentedPills } from "@/shared/admin/filters";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/shared/components/ui/sheet";
import { Switch } from "@/shared/components/ui/switch";
import type { OwnerApproval } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { formatCents, suggestedNetFromPrice } from "@/shared/money";
import { setBoatOwnerAction } from "../../owner-accounts.actions";
import type { OwnerAccountOption } from "../../owner-accounts.types";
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
const KINDS: { value: "INDIVIDUAL" | "BUSINESS"; label: string }[] = [
  { value: "INDIVIDUAL", label: "Person" },
  { value: "BUSINESS", label: "Business" },
];
const PAID_BY: { value: PaidBy; label: string }[] = [
  { value: "DIRECT_DEPOSIT", label: "Direct deposit" },
  { value: "ZELLE", label: "Zelle" },
];
/** The fields that show their own error; any other (a rate's, say) shows under the form. */
const SHOWN = ["ownerAccountId", "name", "contactEmail", "contactPhone", "paidBy", "zelleContact", "mode", "ownerApproval"];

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
            ? suggestedNetFromPrice(r.guestPriceCents, rates.markupPercent, rates.priceRoundingCents)
            : null)
      ),
    ])
  );
}

/**
 * The Set owner sheet (PORTALS 9.8, 7.1), from the boat page's owner row
 * (Change). Pick an existing owner or create one (name, email, phone, how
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
  const [details, setDetails] = useState({ name: "", contactEmail: "", contactPhone: "", zelleContact: "" });
  const [kind, setKind] = useState<"INDIVIDUAL" | "BUSINESS">("INDIVIDUAL");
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
  const message = (key: string) =>
    errors[key]?.[0] ? <p className="text-xs text-destructive">{errors[key]?.[0]}</p> : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const netCents = showNets
      ? rates.rates.map((r) => ({ rateId: r.id, ownerNetCents: dollarsToCentsInput(nets[r.id] ?? "") }))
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
      setError(result.fieldErrors ? (unshown ?? null) : (result.error ?? "Couldn't set the owner."));
      return;
    }
    toast({ title: result.message ?? "Owner set." });
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Sheet open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 bg-card p-0 sm:max-w-lg">
        <SheetHeader className="border-b border-border px-6 py-5 text-left">
          <SheetTitle>Set owner of {boat.name}</SheetTitle>
          <SheetDescription className="sr-only">
            Who owns the boat, whether they&apos;re asked before each booking, and their nets.
          </SheetDescription>
        </SheetHeader>

        <form id="set-owner-form" onSubmit={submit} className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          <section className="space-y-3">
            <SegmentedPills label="Owner" options={WHO} value={who} onChange={setWho} />
            {who === "existing" ? (
              <div className="space-y-1.5">
                <OwnerAccountPicker
                  owners={owners}
                  value={ownerAccountId}
                  onChange={setOwnerAccountId}
                  invalid={Boolean(errors.ownerAccountId)}
                  className="h-10 rounded-xl"
                />
                {message("ownerAccountId")}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="so-name">Name</Label>
                  <Input
                    id="so-name"
                    value={details.name}
                    onChange={setDetail("name")}
                    placeholder="Jane Smith, or Bayview Marine LLC"
                    maxLength={120}
                    className="rounded-xl"
                  />
                  {message("name")}
                </div>
                <SegmentedPills label="Person or business" size="sm" options={KINDS} value={kind} onChange={setKind} />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="so-email">Email</Label>
                    <Input
                      id="so-email"
                      type="email"
                      value={details.contactEmail}
                      onChange={setDetail("contactEmail")}
                      className="rounded-xl"
                    />
                    {message("contactEmail")}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="so-phone">Phone</Label>
                    <Input
                      id="so-phone"
                      type="tel"
                      value={details.contactPhone}
                      onChange={setDetail("contactPhone")}
                      placeholder="+1 305 555 0123"
                      className="rounded-xl"
                    />
                    {message("contactPhone")}
                  </div>
                </div>
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium">How they&apos;re paid</legend>
                  <SegmentedPills label="How they're paid" options={PAID_BY} value={paidBy} onChange={setPaidBy} />
                  {message("paidBy")}
                  {paidBy === "ZELLE" ? (
                    <div className="space-y-1.5 pt-1">
                      <Input
                        aria-label="Their Zelle"
                        value={details.zelleContact}
                        onChange={setDetail("zelleContact")}
                        placeholder="The email or phone their Zelle uses"
                        maxLength={200}
                        className="rounded-xl"
                      />
                      {message("zelleContact")}
                    </div>
                  ) : paidBy === "DIRECT_DEPOSIT" ? (
                    <p className="text-xs text-muted-foreground">They connect their bank in the owner portal.</p>
                  ) : null}
                </fieldset>
                <label className="flex items-center justify-between gap-3 rounded-2xl bg-glass-inset px-4 py-3 ring-1 ring-glass-border">
                  <span className="text-sm font-medium">Invite to the portal</span>
                  <Switch checked={invite} onCheckedChange={setInvite} />
                </label>
              </div>
            )}
          </section>

          {moving ? (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Why it moves</legend>
              <div className="-mx-1 max-w-full overflow-x-auto px-1 pt-1 [scrollbar-width:none]">
                <SegmentedPills label="Why it moves" options={MODES} value={mode} onChange={setMode} />
              </div>
              {message("mode")}
              <p className="text-xs text-muted-foreground">
                {mode === "sale"
                  ? "Its upcoming trips move to the new owner; past trips stay with the old one."
                  : mode === "correction"
                    ? "Every trip on it moves to the new owner, past ones too."
                    : null}
              </p>
            </fieldset>
          ) : null}

          {toHouse ? (
            <p className="text-sm text-muted-foreground">KOS fleet boats never ask an owner.</p>
          ) : (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Owner approval</legend>
              <div className="-mx-1 max-w-full overflow-x-auto px-1 pt-1 [scrollbar-width:none]">
                <SegmentedPills
                  label="Owner approval"
                  options={OWNER_APPROVAL_CHOICES}
                  value={approval}
                  onChange={setApproval}
                />
              </div>
              {message("ownerApproval")}
              {boat.instantBook ? (
                <p className="text-xs text-muted-foreground">Instant Book is on, so only Pre-approved works.</p>
              ) : null}
            </fieldset>
          )}

          {showNets ? (
            <section className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-medium">Owner&apos;s nets</h3>
                <span className="text-xs text-muted-foreground">Margin {rates.markupPercent}%</span>
              </div>
              <div className="divide-y divide-border rounded-2xl bg-glass-inset ring-1 ring-glass-border">
                {rates.rates.map((r) => (
                  <div key={r.id} className="grid grid-cols-[1fr_auto_7rem] items-center gap-3 px-4 py-2.5">
                    <span className="min-w-0 truncate text-sm">
                      {r.label || rateLength(r.unit, r.quantity)}
                      {r.isActive ? null : <span className="text-muted-foreground"> · off</span>}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      Guest {formatCents(r.guestPriceCents, { showZeroCents: false })}
                    </span>
                    <div>
                      <Input
                        aria-label={`Owner's net for ${rateLength(r.unit, r.quantity)}`}
                        inputMode="decimal"
                        value={nets[r.id] ?? ""}
                        onChange={(e) => setNets((n) => ({ ...n, [r.id]: e.target.value }))}
                        placeholder="Net"
                        className="h-9 rounded-xl text-right tabular-nums"
                      />
                      {message(`net.${r.id}`)}
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Suggested as the guest price ÷ (1 + margin), rounded down. A guest price set by hand stays.
              </p>
            </section>
          ) : null}

          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </form>

        <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
          <Button
            type="button"
            variant="glass"
            className="border-0"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button type="submit" form="set-owner-form" className="rounded-full px-5 font-semibold" disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : null}
            Save
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
