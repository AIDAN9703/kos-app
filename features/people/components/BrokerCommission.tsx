"use client";

import { updateBrokerAction } from "@/features/commissions/brokers.actions";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { EditRow, InfoRow, RowField } from "@/shared/components/EditRow";
import { Input } from "@/shared/components/ui/input";
import { formatCents } from "@/shared/money/cents";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { formatBps, parsePercentToBps } from "../domain/people";
import type { PersonBroker } from "../people.types";

type Team = "team" | "outside";

function paidByLine(b: PersonBroker): React.ReactNode {
  if (b.payoutMethod === "ZELLE") {
    const to = b.zelleContact
      ? b.zelleContact.includes("@")
        ? b.zelleContact
        : formatPhoneNumberForDisplay(b.zelleContact)
      : null;
    return to ? `Zelle ${to}` : "Zelle";
  }
  if (b.payoutMethod === "STRIPE") return "Direct deposit";
  return <span className="font-normal text-warning">Not set up</span>;
}

/**
 * A broker's commission (PORTALS 9.7): their usual rate and whether they're
 * on the team, each edited with its pencil, how they're paid, and what
 * they're owed and were paid this year (only when it isn't nothing). Staff
 * with the commission permission edit; the rest read.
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
  const rate = formatBps(broker.commissionBps);
  const save = (patch: Record<string, unknown>) => updateBrokerAction(personId, broker.id, patch);

  return (
    <GlassPanel title="Commission" rows>
      <EditRow
        label="Usual rate"
        editLabel="Edit usual rate"
        readOnly={!canEdit}
        value={rate ?? <span className="font-normal text-muted-foreground">Set on each trip</span>}
        initial={broker.commissionBps === null ? "" : String(broker.commissionBps / 100)}
        onSave={async (text) => {
          const parsed = parsePercentToBps(text);
          if (!parsed.ok) {
            return {
              success: false,
              error: parsed.message,
              fieldErrors: { commissionPercent: [parsed.message] },
            };
          }
          return save({ commissionPercent: text.trim() });
        }}
        edit={(draft, set) => (
          <RowField label="Commission %, empty to set it on each trip" htmlFor="broker-commission">
            <Input
              id="broker-commission"
              inputMode="decimal"
              placeholder="10"
              value={draft}
              onChange={(e) => set(e.target.value)}
              className="max-w-32 tabular-nums"
              autoFocus
            />
          </RowField>
        )}
      />
      <EditRow<Team>
        label="Team or outside"
        readOnly={!canEdit}
        value={broker.isTeam ? "Team" : "Outside"}
        initial={broker.isTeam ? "team" : "outside"}
        onSave={(team) => save({ isTeam: team === "team" })}
        edit={(draft, set) => (
          <SegmentedPills
            label="Team or outside"
            options={[
              { value: "team", label: "Team" },
              { value: "outside", label: "Outside" },
            ]}
            value={draft}
            onChange={set}
            className="self-start"
          />
        )}
      />
      <InfoRow label="How they're paid" value={paidByLine(broker)} />
      {broker.owedCents > 0 ? (
        <InfoRow
          label="Owed"
          value={<span className="tabular-nums">{formatCents(broker.owedCents)}</span>}
        />
      ) : null}
      {broker.paidThisYearCents > 0 ? (
        <InfoRow
          label="Paid this year"
          value={<span className="tabular-nums">{formatCents(broker.paidThisYearCents)}</span>}
        />
      ) : null}
    </GlassPanel>
  );
}
