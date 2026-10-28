"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateBrokerAction } from "@/features/commissions/brokers.actions";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { EditableField } from "@/shared/components/EditableField";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { formatBps, parsePercentToBps } from "../domain/people";
import type { PersonBroker } from "../people.types";
import { ReadOnlyRow } from "./PersonRows";

const usd = (cents: number) => formatCentsAsCurrency(cents, { showCents: false });

function paidByLine(b: PersonBroker): string {
  if (b.payoutMethod === "ZELLE") {
    const to = b.zelleContact
      ? b.zelleContact.includes("@")
        ? b.zelleContact
        : formatPhoneNumberForDisplay(b.zelleContact)
      : null;
    return to ? `Zelle ${to}` : "Zelle";
  }
  if (b.payoutMethod === "STRIPE") return "Direct deposit";
  return "Not set up";
}

/**
 * A broker's commission (PORTALS 9.7): their usual rate, team or outside, how
 * they're paid, and what they're owed and were paid this year. Staff with the
 * commission permission edit the rate and team in place.
 */
export function BrokerCommission({
  personId,
  broker,
  canEdit,
}: {
  personId: string;
  broker: PersonBroker;
  canEdit: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const rate = formatBps(broker.commissionBps);

  const setTeam = (isTeam: boolean) =>
    startTransition(async () => {
      const result = await updateBrokerAction(personId, broker.id, { isTeam });
      toast(
        result.success
          ? { title: "Saved" }
          : { title: "That didn't save", description: result.error, variant: "destructive" }
      );
      if (result.success) router.refresh();
    });

  return (
    <GlassPanel title="Commission" className="gap-0 px-5 pb-1">
      {canEdit ? (
        <EditableField
          label="Rate"
          fields={[
            {
              key: "commissionPercent",
              label: "Commission %",
              placeholder: "10",
              inputMode: "decimal",
              compact: true,
            },
          ]}
          values={{
            commissionPercent:
              broker.commissionBps === null ? "" : String(broker.commissionBps / 100),
          }}
          displayValue={rate}
          description={
            rate ? undefined : "No usual rate: each trip's commission is set on the trip."
          }
          onSave={async (values) => {
            const parsed = parsePercentToBps(values.commissionPercent);
            if (!parsed.ok) {
              return {
                success: false,
                error: parsed.message,
                fieldErrors: { commissionPercent: [parsed.message] },
              };
            }
            return updateBrokerAction(personId, broker.id, {
              commissionPercent: values.commissionPercent ?? "",
            });
          }}
        />
      ) : (
        <ReadOnlyRow label="Rate">{rate ?? "Not set"}</ReadOnlyRow>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-4">
        <p className="text-[13px] text-muted-foreground">Team or outside</p>
        {canEdit ? (
          <SegmentedPills
            label="Team or outside"
            size="sm"
            options={[
              { value: "team", label: "Team" },
              { value: "outside", label: "Outside" },
            ]}
            value={broker.isTeam ? "team" : "outside"}
            onChange={(v) => {
              if (!pending && (v === "team") !== broker.isTeam) setTeam(v === "team");
            }}
          />
        ) : (
          <span className="text-[15px] text-foreground">{broker.isTeam ? "Team" : "Outside"}</span>
        )}
      </div>
      <ReadOnlyRow label="How they're paid">{paidByLine(broker)}</ReadOnlyRow>
      <ReadOnlyRow label="Owed">
        <span className="tabular-nums">
          {broker.owedCents > 0 ? usd(broker.owedCents) : "Nothing"}
        </span>
      </ReadOnlyRow>
      <ReadOnlyRow label="Paid this year">
        <span className="tabular-nums">
          {broker.paidThisYearCents > 0 ? usd(broker.paidThisYearCents) : "Nothing yet"}
        </span>
      </ReadOnlyRow>
    </GlassPanel>
  );
}
