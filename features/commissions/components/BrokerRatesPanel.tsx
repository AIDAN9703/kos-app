"use client";

import { useEffect } from "react";
import { parsePercentToBps } from "@/features/people/domain/people";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { EditRow, RowField } from "@/shared/components/EditRow";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { updateBrokerAction } from "../brokers.actions";
import type { BrokerRatesVM } from "../commissions.types";
import { rateLine } from "../domain/broker-rates";

type Broker = BrokerRatesVM["brokers"][number];
type Team = "team" | "outside";

interface Draft {
  percent: string;
  team: Team;
}

/**
 * Broker rates on Money > Commissions (PORTALS 9.9): every active broker
 * record's usual rate and whether it's on the team, one pencil row each, and
 * Save sends both. Only an outside broker who signs in, and isn't an admin,
 * has clients and earns, by Zelle; any other record says it doesn't earn
 * (rateLine), and the server refuses a switch that would break that. A
 * booked trip keeps the rate it was booked at. Staff without
 * commission:manage read.
 */
export function BrokerRatesPanel({ rates }: { rates: BrokerRatesVM }) {
  // A trip's link to #broker-rates (CommissionsTab's wrapper) lands on Money's skeleton
  // first, where Next looks for the anchor, doesn't find it and gives up; so the panel
  // jumps there itself once it's in. Below xl it's the last thing on the page.
  useEffect(() => {
    if (window.location.hash === "#broker-rates") {
      document.getElementById("broker-rates")?.scrollIntoView();
    }
  }, []);

  if (rates.brokers.length === 0) {
    return (
      <GlassPanel title="Broker rates">
        <EmptyLine>No brokers yet. Add one from People, as staff with the Broker role.</EmptyLine>
      </GlassPanel>
    );
  }
  return (
    <GlassPanel
      title="Broker rates"
      rows
      aside={
        rates.canEdit ? null : <span className="text-[13px] text-muted-foreground">Read-only</span>
      }
    >
      {rates.brokers.map((b) => (
        <RateRow key={b.brokerId} broker={b} canEdit={rates.canEdit} />
      ))}
    </GlassPanel>
  );
}

function RateRow({ broker, canEdit }: { broker: Broker; canEdit: boolean }) {
  const inputId = `broker-rate-${broker.brokerId}`;
  return (
    <EditRow<Draft>
      stacked
      label={broker.name}
      editLabel={`Edit rate for ${broker.name}`}
      readOnly={!canEdit}
      value={rateLine(broker)}
      initial={{
        percent: broker.rateBps === null ? "" : String(broker.rateBps / 100),
        team: broker.isTeam ? "team" : "outside",
      }}
      onSave={async (draft) => {
        // Checked here first, so a typo says so without a round trip; the server checks it again.
        const parsed = parsePercentToBps(draft.percent);
        if (!parsed.ok) {
          return {
            success: false,
            error: parsed.message,
            fieldErrors: { commissionPercent: [parsed.message] },
          };
        }
        return updateBrokerAction(broker.brokerId, broker.brokerId, {
          commissionPercent: draft.percent.trim(),
          isTeam: draft.team === "team",
        });
      }}
      edit={(draft, set) => (
        <>
          <RowField
            label="Commission %, empty for none"
            htmlFor={inputId}
            hint="Of what KOS keeps. A booked trip keeps the rate it was booked at."
          >
            <Input
              id={inputId}
              inputMode="decimal"
              placeholder="10"
              value={draft.percent}
              onChange={(e) => set({ ...draft, percent: e.target.value })}
              aria-describedby={`${inputId}-message`}
              className="max-w-32 tabular-nums"
              autoFocus
            />
          </RowField>
          <Field
            label="Team or outside"
            hint="Only an outside broker who signs in, and isn't an admin, has clients and earns."
          >
            <SegmentedPills<Team>
              label="Team or outside"
              options={[
                { value: "team", label: "Team" },
                { value: "outside", label: "Outside" },
              ]}
              value={draft.team}
              onChange={(team) => set({ ...draft, team })}
            />
          </Field>
        </>
      )}
    />
  );
}
