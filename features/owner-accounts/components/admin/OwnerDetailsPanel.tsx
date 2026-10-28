"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { Loader2 } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { Button } from "@/shared/components/ui/button";
import { Switch } from "@/shared/components/ui/switch";
import { EditableField } from "@/shared/components/EditableField";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { refreshOwnerDirectDepositAction } from "@/features/owner-payouts/owner-payouts.actions";
import {
  deleteOwnerAccountAction,
  setOwnerTextsAgreedAction,
  updateOwnerAccountAction,
} from "../../owner-accounts.actions";
import { OWNER_KIND_LABELS, zelleLabel } from "../../owner-accounts.constants";
import type { OwnerAccountDetail, OwnerAccountKind } from "../../owner-accounts.types";

function Row({ label, children, aside }: { label: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border py-4 last:border-b-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-primary">{label}</p>
        <div className="mt-0.5 text-[15px] text-foreground">{children}</div>
      </div>
      {aside}
    </div>
  );
}

/** Owner dates read on KOS's home clock. */
const HOME_ZONE = "America/New_York";

/** Agreed to texts, in words (PORTALS 9.7): "Yes · Oct 2", "Texted STOP · Oct 5", "No". */
function textsLine(a: OwnerAccountDetail): string {
  const day = (d: Date) => formatInTimeZone(d, HOME_ZONE, "MMM d");
  if (a.smsOptedOutAt) return `Texted STOP · ${day(a.smsOptedOutAt)}`;
  return a.smsConsentAt ? `Yes · ${day(a.smsConsentAt)}` : "No";
}

/** How they're paid, in words: the bank Stripe pays, Zelle, or not set up. */
function paidByLine(a: OwnerAccountDetail): string {
  if (a.payoutMethod === "ZELLE") return "Zelle";
  if (a.stripeReady) return `Direct deposit${a.stripeBankLast4 ? ` •••${a.stripeBankLast4}` : ""}`;
  if (a.stripeStarted) return "Direct deposit, started: Stripe still needs details from them";
  return "Not set up: they choose in their owner portal";
}

/**
 * Who the owner is and how KOS pays them (PORTALS 9.7, Details), each row
 * edited in place. Every save sends the whole owner, with the one row changed.
 * KOS fleet has no payout rows: it isn't paid out.
 */
export function OwnerDetailsPanel({ account }: { account: OwnerAccountDetail }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const canDelete = !account.isHouse && account.boats.length === 0;

  const current = {
    name: account.name,
    kind: account.kind,
    contactEmail: account.contactEmail ?? "",
    contactPhone: account.contactPhone ?? "",
    zelleContact: account.zelleContact ?? "",
    adminNotes: account.adminNotes ?? "",
  };
  const save = (patch: Record<string, string | null>): Promise<ActionResponse<null>> =>
    updateOwnerAccountAction(account.id, { ...current, ...patch }).then((r) => ({ ...r, data: null }));

  function setKind(kind: OwnerAccountKind) {
    if (kind === account.kind) return;
    startTransition(async () => {
      const result = await save({ kind });
      toast(
        result.success
          ? { title: "Saved" }
          : { title: "That didn't save", description: result.error, variant: "destructive" }
      );
      if (result.success) router.refresh();
    });
  }

  /** Ticked after a call (PORTALS 7.3): asks then go by text too, while they haven't texted STOP. */
  function setTexts(agreed: boolean) {
    startTransition(async () => {
      const result = await setOwnerTextsAgreedAction(account.id, { agreed });
      toast(
        result.success
          ? { title: agreed ? "Agreed to texts" : "Texts off" }
          : { title: "That didn't save", description: result.error, variant: "destructive" }
      );
      if (result.success) router.refresh();
    });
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

  function remove() {
    startTransition(async () => {
      const result = await deleteOwnerAccountAction(account.id);
      if (!result.success) {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: result.message ?? "Deleted" });
      router.replace("/admin/people?role=owner");
    });
  }

  return (
    <GlassPanel title="Details" className="gap-0 px-5 pb-1">
      <div id="owner-details" className="scroll-mt-24" />
      <EditableField
        label="Name"
        fields={[{ key: "name", label: "Name", required: true }]}
        values={{ name: account.name }}
        onSave={save}
      />
      <Row
        label="Kind"
        aside={
          <SegmentedPills
            label="Kind"
            size="sm"
            options={(Object.keys(OWNER_KIND_LABELS) as OwnerAccountKind[]).map((k) => ({
              value: k,
              label: OWNER_KIND_LABELS[k],
            }))}
            value={account.kind}
            onChange={(k) => !pending && setKind(k)}
          />
        }
      >
        {OWNER_KIND_LABELS[account.kind]}
      </Row>
      <EditableField
        label="Contact email"
        fields={[{ key: "contactEmail", label: "Contact email", type: "email" }]}
        values={{ contactEmail: account.contactEmail }}
        description={account.isHouse ? undefined : "Where invites and requests go."}
        onSave={save}
      />
      <EditableField
        label="Contact phone"
        fields={[{ key: "contactPhone", label: "Contact phone", type: "tel", placeholder: "+1 305 555 0123" }]}
        values={{ contactPhone: account.contactPhone }}
        displayValue={formatPhoneNumberForDisplay(account.contactPhone) || null}
        onSave={save}
      />
      {account.isHouse ? null : (
        <>
          <Row
            label="How they're paid"
            aside={
              account.stripeStarted ? (
                <Button variant="glass" className="h-8 border-0 px-3 text-xs" onClick={checkStripe} disabled={pending}>
                  {pending ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  Check with Stripe
                </Button>
              ) : null
            }
          >
            {paidByLine(account)}
          </Row>
          <EditableField
            label="Zelle contact"
            fields={[{ key: "zelleContact", label: "The email or phone their Zelle uses" }]}
            values={{ zelleContact: account.zelleContact ? zelleLabel(account.zelleContact) : null }}
            onSave={save}
          />
          <Row
            label="Agreed to texts"
            aside={
              <Switch
                checked={account.smsConsentAt !== null && account.smsOptedOutAt === null}
                onCheckedChange={setTexts}
                disabled={pending || account.smsOptedOutAt !== null || !account.contactPhone}
                aria-label="Agreed to texts"
              />
            }
          >
            {textsLine(account)}
          </Row>
        </>
      )}
      <EditableField
        label="Admin notes"
        fields={[{ key: "adminNotes", label: "Notes", type: "textarea" }]}
        values={{ adminNotes: account.adminNotes }}
        description="Only KOS sees these."
        onSave={save}
      />
      {canDelete ? (
        <div className="py-4">
          <Button variant="glass" className="border-0 text-destructive" onClick={remove} disabled={pending}>
            Delete owner
          </Button>
        </div>
      ) : null}
    </GlassPanel>
  );
}
