"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { Loader2, Pencil } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { Button } from "@/shared/components/ui/button";
import { Switch } from "@/shared/components/ui/switch";
import { EditableField } from "@/shared/components/EditableField";
import { saveError } from "@/shared/components/EditRow";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { refreshOwnerDirectDepositAction } from "@/features/owner-payouts/owner-payouts.actions";
import { setOwnerTextsAgreedAction, updateOwnerAccountAction } from "../../owner-accounts.actions";
import { OWNER_KIND_LABELS, zelleLabel } from "../../owner-accounts.constants";
import type { OwnerPayoutSetup } from "@/features/owner-payouts/payout.types";
import type { OwnerAccountDetail, OwnerAccountKind } from "../../owner-accounts.types";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";

/** A row in EditableField's look whose control sits on the right (a button) in place of the pencil. */
function Row({
  label,
  children,
  aside,
}: {
  label: string;
  children?: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-4 last:border-b-0">
      <div className="min-w-0">
        <p className="text-[13px] text-muted-foreground">{label}</p>
        {children ? <div className="mt-0.5 text-[15px] text-foreground">{children}</div> : null}
      </div>
      {aside}
    </div>
  );
}

/**
 * A row in EditableField's look for a value that isn't text (pills, a
 * switch): the pencil opens its control with Save and Cancel, as EditRow
 * does, and Save sends just that row. `readOnly` drops the pencil, with
 * `description` saying why.
 */
function PencilRow<T>({
  label,
  value,
  initial,
  description,
  readOnly = false,
  edit,
  onSave,
}: {
  label: string;
  value: React.ReactNode;
  initial: T;
  description?: string;
  readOnly?: boolean;
  edit: (draft: T, set: (next: T) => void) => React.ReactNode;
  onSave: (draft: T) => Promise<ActionResponse<unknown>>;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<T | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (draft === null) return;
    setSaving(true);
    setError(null);
    const result = await onSave(draft).catch(
      (): ActionResponse<unknown> => ({
        success: false,
        error: "We couldn't save that. Please try again.",
      })
    );
    setSaving(false);
    if (!result.success) {
      setError(saveError(result));
      return;
    }
    setDraft(null);
    router.refresh();
  }

  if (draft !== null) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="border-b border-border py-4 last:border-b-0"
      >
        <p className="text-[13px] font-medium text-foreground/85">{label}</p>
        <div className="mt-3">{edit(draft, setDraft)}</div>
        {description ? (
          <p className="mt-2 text-xs leading-5 text-muted-foreground">{description}</p>
        ) : null}
        {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
        <div className="mt-4 flex items-center gap-2">
          <Button type="submit" size="pill-sm" disabled={saving || draft === initial}>
            {saving ? <Loader2 className="animate-spin" /> : null}
            {saving ? "Saving…" : "Save"}
          </Button>
          <Button
            type="button"
            size="pill-sm"
            variant="glass"
            disabled={saving}
            onClick={() => {
              setDraft(null);
              setError(null);
            }}
          >
            Cancel
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-4 last:border-b-0">
      <div className="min-w-0">
        <p className="text-[13px] text-muted-foreground">{label}</p>
        <div className="mt-0.5 text-[15px] text-foreground">{value}</div>
        {description ? (
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {readOnly ? null : (
        <button
          type="button"
          onClick={() => {
            setError(null);
            setDraft(initial);
          }}
          aria-label={`Edit ${label.toLowerCase()}`}
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
        >
          <Pencil className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/** Agreed to texts, in words (PORTALS 9.7): "Yes · Oct 2", "Texted STOP · Oct 5", "No". */
function textsLine(a: OwnerAccountDetail): string {
  const day = (d: Date) => formatInTimeZone(d, TEAM_TIMEZONE, "MMM d");
  if (a.smsOptedOutAt) return `Texted STOP · ${day(a.smsOptedOutAt)}`;
  return a.smsConsentAt ? `Yes · ${day(a.smsConsentAt)}` : "No";
}

/**
 * How they're paid, beyond the header's "Paid by" line: only the cases that
 * need a word more (Stripe still waiting on them, or nothing chosen yet).
 */
function paidByNote(a: OwnerPayoutSetup): string | null {
  if (a.payoutMethod === "ZELLE" || a.stripeReady) return null;
  if (a.stripeStarted) return "Direct deposit, started: Stripe still needs details from them";
  return "Not set up: they choose in their owner portal";
}

/**
 * The row's words when Stripe is started and paidByNote has none: how
 * they're paid, as the header says it, then where Stripe stands. Only
 * STRIPE pays by direct deposit; a Zelle owner may also have started it.
 */
function stripeLine(a: OwnerPayoutSetup): string {
  if (a.payoutMethod === "ZELLE") {
    return a.stripeReady
      ? "Zelle. Direct deposit is also set up with Stripe"
      : "Zelle. Direct deposit was started with Stripe";
  }
  if (a.payoutMethod === "STRIPE") return "Direct deposit, set up with Stripe";
  return "Not chosen yet: direct deposit is set up with Stripe";
}

/**
 * Who the owner is and how KOS pays them (PORTALS 9.7, Details), each row
 * edited in place with its pencil (or its pills or switch). Every save sends
 * the whole owner, with the one row changed. KOS fleet has no type and no
 * payout rows: it's KOS, and it isn't paid out. Nor does a viewer without
 * payout:view (`account.payoutSetup` null): their saves send no Zelle, so
 * the stored one stays. Anyone who sees it may change their Zelle; nothing
 * is paid to a new one until a super admin approves it on Money (B39).
 * Deleting an owner is in the header's ⋯.
 */
export function OwnerDetailsPanel({
  account,
  may = { edit: true, contact: true },
}: {
  account: OwnerAccountDetail;
  /**
   * What the viewer's role may change, as the doors decide: `edit`
   * (owner:edit) any of it; `contact` the email and phone, and turning texts
   * on, which while nobody is in the Owner role decide who gets the pay
   * (owner:members then). A row the viewer may not change has no pencil.
   */
  may?: { edit: boolean; contact: boolean };
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const setup = account.payoutSetup;

  const current = {
    name: account.name,
    kind: account.kind,
    contactEmail: account.contactEmail ?? "",
    contactPhone: account.contactPhone ?? "",
    ...(setup ? { zelleContact: setup.zelleContact ?? "" } : {}),
    adminNotes: account.adminNotes ?? "",
  };
  const save = (patch: Record<string, string | null>): Promise<ActionResponse<null>> =>
    updateOwnerAccountAction(account.id, { ...current, ...patch }).then((r) => ({
      ...r,
      data: null,
    }));

  /** Ticked after a call (PORTALS 7.3): asks then go by text too, while they haven't texted STOP. */
  async function setTexts(agreed: boolean): Promise<ActionResponse<unknown>> {
    const result = await setOwnerTextsAgreedAction(account.id, { agreed });
    if (result.success) toast({ title: agreed ? "Agreed to texts" : "Texts off" });
    return result;
  }

  function checkStripe() {
    startTransition(async () => {
      const result = await refreshOwnerDirectDepositAction(account.id);
      toast({
        title: result.success ? (result.message ?? "Checked") : "That didn't work",
        description: result.success ? undefined : result.error,
        variant: result.success ? undefined : "destructive",
      });
      if (result.success) router.refresh();
    });
  }

  return (
    <GlassPanel title="Details" rows>
      <div id="owner-details" className="scroll-mt-24" />
      <EditableField
        label="Name"
        fields={[{ key: "name", label: "Name", required: true }]}
        values={{ name: account.name }}
        readOnly={!may.edit}
        onSave={save}
      />
      {account.isHouse ? null : (
        <PencilRow<OwnerAccountKind>
          label="Type"
          value={OWNER_KIND_LABELS[account.kind]}
          initial={account.kind}
          readOnly={!may.edit}
          onSave={(kind) => save({ kind })}
          edit={(draft, set) => (
            <SegmentedPills
              label="Type"
              options={(Object.keys(OWNER_KIND_LABELS) as OwnerAccountKind[]).map((k) => ({
                value: k,
                label: OWNER_KIND_LABELS[k],
              }))}
              value={draft}
              onChange={set}
              className="self-start"
            />
          )}
        />
      )}
      <EditableField
        label="Contact email"
        fields={[{ key: "contactEmail", label: "Contact email", type: "email" }]}
        values={{ contactEmail: account.contactEmail }}
        description={
          account.isHouse
            ? undefined
            : "Gets every booking request. Once someone has joined, it gets them without the pay."
        }
        readOnly={!may.edit || !may.contact}
        onSave={save}
      />
      <EditableField
        label="Contact phone"
        fields={[
          {
            key: "contactPhone",
            label: "Contact phone",
            type: "tel",
            placeholder: "+1 305 555 0123",
          },
        ]}
        values={{ contactPhone: account.contactPhone }}
        displayValue={formatPhoneNumberForDisplay(account.contactPhone) || null}
        readOnly={!may.edit || !may.contact}
        onSave={save}
      />
      {account.isHouse ? null : (
        <>
          {setup && (paidByNote(setup) || setup.stripeStarted) ? (
            <Row
              label="How they're paid"
              aside={
                setup.stripeStarted && may.edit ? (
                  <Button variant="glass" size="pill-sm" onClick={checkStripe} disabled={pending}>
                    {pending ? <Loader2 className="animate-spin" /> : null}
                    Check with Stripe
                  </Button>
                ) : null
              }
            >
              {paidByNote(setup) ?? (
                <span className="text-muted-foreground">{stripeLine(setup)}</span>
              )}
            </Row>
          ) : null}
          {setup ? (
            <EditableField
              label="Zelle contact"
              fields={[{ key: "zelleContact", label: "The email or phone their Zelle uses" }]}
              values={{
                zelleContact: setup.zelleContact ? zelleLabel(setup.zelleContact) : null,
              }}
              description="A new Zelle waits for a super admin's Approve before anything is paid to it."
              readOnly={!may.edit}
              onSave={save}
            />
          ) : null}
          <PencilRow<boolean>
            label="Agreed to texts"
            value={textsLine(account)}
            initial={account.smsConsentAt !== null && account.smsOptedOutAt === null}
            readOnly={
              !may.edit ||
              account.smsOptedOutAt !== null ||
              !account.contactPhone ||
              // Turning them on is the contact's (owner:members while it gets the pay).
              (!may.contact && account.smsConsentAt === null)
            }
            description={
              account.smsOptedOutAt !== null
                ? "Only they can turn texts back on, by texting START."
                : !account.contactPhone
                  ? "Add a contact phone first."
                  : undefined
            }
            onSave={setTexts}
            edit={(draft, set) => (
              <label className="flex items-center gap-3 text-sm text-foreground">
                <Switch checked={draft} onCheckedChange={set} aria-label="Agreed to texts" />
                {draft ? "They agreed to texts" : "No texts"}
              </label>
            )}
          />
        </>
      )}
      <EditableField
        label="Admin notes"
        fields={[{ key: "adminNotes", label: "Notes", type: "textarea" }]}
        values={{ adminNotes: account.adminNotes }}
        description="Only KOS sees these."
        readOnly={!may.edit}
        onSave={save}
      />
    </GlassPanel>
  );
}
