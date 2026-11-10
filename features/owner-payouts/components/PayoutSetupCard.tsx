"use client";

import { useCallback, useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Landmark, Loader2, Smartphone, type LucideIcon } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { EditRow, RowField } from "@/shared/components/EditRow";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { zelleLabel } from "@/features/owner-accounts/owner-accounts.constants";
import { ToneChip } from "@/features/owner-dashboard/components/ToneChip";
import { bankWords } from "@/features/owner-dashboard/payout-words";
import {
  chooseMyPayoutMethodAction,
  openMyStripeDashboardAction,
  saveMyZelleAction,
  startMyDirectDepositAction,
} from "../owner-payouts.actions";
import type { OwnerPayoutSetup } from "../payout.types";

type OwnerPayoutMethod = "STRIPE" | "ZELLE";

/**
 * How KOS pays this owner: direct deposit (they set it up on Stripe's site;
 * KOS never sees their bank details) or Zelle. Owners only. A new or changed
 * Zelle or bank shows "Waiting for KOS to approve it" until a super admin
 * does (B39). `readOnly` (an admin's "Open as owner") shows where it stands
 * with no buttons or pencil.
 */
export function PayoutSetupCard({
  setup,
  linkExpired,
  readOnly = false,
  className,
}: {
  setup: OwnerPayoutSetup;
  /** Back from an expired Stripe setup link. */
  linkExpired?: boolean;
  readOnly?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [zelleOpen, setZelleOpen] = useState(false);
  const [zelleError, setZelleError] = useState<string | null>(null);

  function run<T>(work: () => Promise<ActionResponse<T>>, after?: (data: T | undefined) => void) {
    startTransition(async () => {
      const result = await work();
      if (!result.success) {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        return;
      }
      if (result.message) toast({ title: result.message });
      after?.(result.data);
      router.refresh();
    });
  }

  /** Stripe links are one-time; go there in this tab. */
  function goToStripe(work: () => Promise<ActionResponse<string>>) {
    startTransition(async () => {
      const result = await work();
      if (!result.success || !result.data) {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        return;
      }
      window.location.href = result.data;
    });
  }

  async function saveZelle(contact: string): Promise<ActionResponse<unknown>> {
    setZelleError(null);
    const result = await saveMyZelleAction({ zelleContact: contact });
    if (result.success) return result;
    setZelleError(
      result.fieldErrors?.zelleContact?.[0] ?? result.error ?? "Check the email or phone."
    );
    // The message shows in the field; an empty error keeps the row open without repeating it.
    return { success: false, error: "" };
  }

  /** The Zelle row opened or closed: a fresh start for its error. */
  const zelleRow = useCallback((open: boolean) => {
    setZelleOpen(open);
    setZelleError(null);
  }, []);

  const choose = (method: OwnerPayoutMethod) => run(() => chooseMyPayoutMethodAction(method));
  const isChosen = (method: OwnerPayoutMethod) => setup.payoutMethod === method;

  return (
    <GlassPanel
      title="How KOS pays you"
      aside={readOnly ? <span className="text-[13px] text-muted-foreground">Read-only</span> : null}
      className={className}
    >
      <p className="text-sm text-muted-foreground">
        KOS pays you for each charter once it releases it after the trip, and emails you when it
        goes out.
      </p>

      <ul className="-mx-5 -mb-5 divide-y divide-glass-border border-t border-glass-border">
        <MethodRow
          icon={Landmark}
          title="Direct deposit"
          chosen={isChosen("STRIPE")}
          line={
            setup.stripeReady
              ? setup.bankApproval === "WAITING"
                ? `Your bank${setup.stripeBankLast4 ? ` •••${setup.stripeBankLast4}` : ""} is waiting for KOS to approve it. Nothing is paid to it until then.`
                : `When a guest pays, your share is held in your Stripe account; it goes to ${bankWords(setup.stripeBankLast4)} once KOS releases it after the trip.`
              : setup.stripeStarted
                ? linkExpired
                  ? "That setup link expired. Pick up where you left off."
                  : "Stripe still needs a few details from you."
                : "Paid straight to your bank once KOS releases each trip's pay. Set up securely with Stripe; KOS never sees your bank details."
          }
          actions={
            readOnly ? null : setup.stripeReady ? (
              <>
                {isChosen("STRIPE") ? null : (
                  <Button
                    variant="glass"
                    size="pill"
                    disabled={pending}
                    onClick={() => choose("STRIPE")}
                  >
                    Use this
                  </Button>
                )}
                <Button
                  variant="glass"
                  size="pill"
                  disabled={pending}
                  onClick={() => goToStripe(openMyStripeDashboardAction)}
                >
                  Stripe dashboard
                  <ExternalLink className="size-3.5" />
                </Button>
              </>
            ) : (
              // While the Zelle row is open its Save is the gold button, so this one steps back.
              <Button
                variant={zelleOpen ? "glass" : "default"}
                size="pill"
                disabled={pending}
                onClick={() => goToStripe(startMyDirectDepositAction)}
              >
                {pending ? <Loader2 className="size-4 animate-spin" /> : null}
                {setup.stripeStarted ? "Finish setup" : "Set up direct deposit"}
              </Button>
            )
          }
        />

        <MethodRow
          icon={Smartphone}
          title="Zelle"
          chosen={isChosen("ZELLE")}
          line={
            setup.zelleApproval === "WAITING"
              ? "Waiting for KOS to approve this Zelle. Nothing is sent to it until then."
              : "Sent by the KOS team to the email or phone your Zelle uses."
          }
          actions={
            // Where direct deposit's is (on a phone, under the contact), and only once
            // there's a contact to send to.
            readOnly || zelleOpen || !setup.zelleContact || isChosen("ZELLE") ? null : (
              <Button
                variant="glass"
                size="pill"
                disabled={pending}
                onClick={() => choose("ZELLE")}
              >
                Use this
              </Button>
            )
          }
        >
          <EditRow<string>
            label="Send to"
            editLabel="Edit Zelle contact"
            readOnly={readOnly}
            // Under the label, so an email has the row's width on a phone.
            stacked
            value={
              setup.zelleContact ? (
                <span className="wrap-anywhere">{zelleLabel(setup.zelleContact)}</span>
              ) : (
                <span className="text-muted-foreground">Not added yet</span>
              )
            }
            initial={setup.zelleContact ? zelleLabel(setup.zelleContact) : ""}
            onSave={saveZelle}
            edit={(draft, set) => (
              <ZelleField value={draft} onChange={set} error={zelleError} onOpen={zelleRow} />
            )}
          />
        </MethodRow>
      </ul>
    </GlassPanel>
  );
}

/**
 * The Zelle row's input. It tells the card while it's on screen, so the
 * direct deposit button can step back from gold.
 */
function ZelleField({
  value,
  onChange,
  error,
  onOpen,
}: {
  value: string;
  onChange: (next: string) => void;
  error: string | null;
  onOpen: (open: boolean) => void;
}) {
  useEffect(() => {
    onOpen(true);
    return () => onOpen(false);
  }, [onOpen]);

  return (
    <RowField label="Zelle email or phone" htmlFor="zelle-contact" error={error}>
      <Input
        id="zelle-contact"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="name@email.com or (305) 555-0142"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "zelle-contact-message" : undefined}
        autoFocus
      />
    </RowField>
  );
}

/**
 * One way to be paid: its icon, name (with "How you're paid" when it's the
 * one), a line on where it stands, and its buttons. `children` (the Zelle
 * contact row) go under the words. On a phone the buttons come last, full
 * width, so Zelle's "Use this" sits under the contact it uses.
 */
function MethodRow({
  icon: Icon,
  title,
  chosen,
  line,
  actions,
  children,
}: {
  icon: LucideIcon;
  title: string;
  chosen: boolean;
  line: ReactNode;
  actions: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-3 px-5 py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground sm:mt-0" />
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
          {title}
          {chosen ? <ToneChip tone="success">How you&apos;re paid</ToneChip> : null}
        </p>
        <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{line}</p>
      </div>
      {actions ? (
        <div className="col-start-2 flex flex-wrap items-center gap-2 max-sm:order-last max-sm:*:flex-1 sm:col-start-3 sm:justify-end">
          {actions}
        </div>
      ) : null}
      {children ? <div className="col-start-2 sm:col-end-4">{children}</div> : null}
    </li>
  );
}
