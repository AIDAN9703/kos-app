"use client";

import Link from "next/link";
import type { ClientRow } from "@/features/customers/customer.types";
import { zelleLabel } from "@/features/owner-accounts/owner-accounts.constants";
import { parsePercentToBps } from "@/features/commissions/domain/broker-rates";
import { ReadOnlyRow } from "@/features/people/components/PersonRows";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { TripRef } from "@/features/trips/components/shared/TripRef";
import { dayWords } from "@/shared/domain/when-words";
import { GlassPanel } from "@/shared/admin/components/glass";
import { EditableField } from "@/shared/components/EditableField";
import { formatBps, formatCents } from "@/shared/money/cents";
import { updateBrokerAction } from "../brokers.actions";
import type { BrokerPanelVM } from "../commissions.types";
import { RATE_HINT, TEAM_DOESNT_EARN } from "../domain/broker-rates";

/** Money > Commissions, where brokers are paid (Mark paid). */
const COMMISSIONS_HREF = "/admin/money?tab=commissions";

/**
 * The Broker panel on a broker's person page (PORTALS 9.7), by `panel.show`:
 * - An outside broker who signs in: Rate and Zelle (a super admin edits
 *   them, `canEdit`; anyone else reads), Owed and Paid this year as Money >
 *   Commissions and their Earnings say them, and how many clients they have
 *   (listed in the Clients tab). Paying them is on Commissions, linked here.
 * - A record that can't earn (the team's, an admin's): one line.
 * - A former broker still owed something or paid this year: the same rows,
 *   read-only, under "No longer a broker".
 * Nothing when `panel.show` is null. `personId` is the page's own id. A
 * viewer without commission:view-all (`panel.money` false) gets only the
 * Clients row: the door sends no rate, Zelle, owed or paid.
 */
export function PersonBrokerPanel({
  personId,
  panel,
  canEdit,
}: {
  personId: string;
  panel: BrokerPanelVM;
  canEdit: boolean;
}) {
  if (panel.show === null) return null;
  if (panel.show === "team") {
    return (
      <GlassPanel title="Broker" rows>
        <ReadOnlyRow label="Rate">{TEAM_DOESNT_EARN}</ReadOnlyRow>
      </GlassPanel>
    );
  }

  const former = panel.show === "former";
  const editable = canEdit && !former;
  const save = (values: Record<string, string | null>) =>
    updateBrokerAction(personId, panel.brokerId, values);

  return (
    <GlassPanel
      title="Broker"
      rows
      aside={
        <Link
          href={COMMISSIONS_HREF}
          className="text-[13px] text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
        >
          Commissions
        </Link>
      }
    >
      {former ? (
        <p className="border-b border-border py-4 text-sm text-muted-foreground">
          No longer a broker. What they&apos;re owed is still paid from Commissions.
        </p>
      ) : null}
      {panel.money ? (
        <BrokerMoneyRows panel={panel} editable={editable} former={former} save={save} />
      ) : null}
      <ReadOnlyRow label="Clients">
        {panel.clientCount === 0 ? (
          <span className="text-muted-foreground">None yet</span>
        ) : (
          `${panel.clientCount} ${panel.clientCount === 1 ? "client" : "clients"}`
        )}
      </ReadOnlyRow>
    </GlassPanel>
  );
}

/** Rate, Zelle, Owed and Paid this year: only for a viewer with commission:view-all. */
function BrokerMoneyRows({
  panel,
  editable,
  former,
  save,
}: {
  panel: BrokerPanelVM;
  editable: boolean;
  former: boolean;
  save: (values: Record<string, string | null>) => ReturnType<typeof updateBrokerAction>;
}) {
  return (
    <>
      <EditableField
        label="Rate"
        fields={[
          {
            key: "commissionPercent",
            label: "Commission %",
            inputMode: "decimal",
            compact: true,
            placeholder: "10",
            required: true,
          },
        ]}
        values={{
          commissionPercent: panel.rateBps === null ? null : String(panel.rateBps / 100),
        }}
        displayValue={panel.rateBps === null ? null : formatBps(panel.rateBps)}
        empty="Not set: no commission until it has one"
        readOnly={!editable}
        description={editable ? RATE_HINT : former ? undefined : "A super admin sets broker rates."}
        onSave={async (values) => {
          // Checked here first, so a typo says so without a round trip; the server checks it again.
          const parsed = parsePercentToBps(values.commissionPercent);
          if (!parsed.ok) {
            return {
              success: false,
              error: parsed.message,
              fieldErrors: { commissionPercent: [parsed.message] },
            };
          }
          return save(values);
        }}
      />
      <EditableField
        label="Zelle contact"
        fields={[{ key: "zelleContact", label: "The email or phone their Zelle uses" }]}
        values={{ zelleContact: panel.zelleContact ? zelleLabel(panel.zelleContact) : null }}
        empty="Not set"
        readOnly={!editable}
        description={
          editable || former ? undefined : "A super admin changes where brokers are paid."
        }
        onSave={save}
      />
      <ReadOnlyRow label="Owed">
        <span className="tabular-nums">{formatCents(panel.owedCents ?? 0)}</span>
        <span className="block text-[13px] text-muted-foreground">{panel.owedLine}</span>
      </ReadOnlyRow>
      <ReadOnlyRow label="Paid this year">
        <span className="tabular-nums">{formatCents(panel.paidThisYearCents ?? 0)}</span>
      </ReadOnlyRow>
    </>
  );
}

const tripsWord = (n: number) => `${n} trip${n === 1 ? "" : "s"}`;

/**
 * A broker's clients on their person page (the Clients tab), by name: each
 * opens the client's page, with how many trips they have with the broker and
 * the next one (or else the latest) by its day and stage. Never commission.
 */
export function BrokerClientsList({ clients, now }: { clients: ClientRow[]; now: Date }) {
  return (
    <ul className="-mx-2">
      {clients.map((c) => (
        <li key={c.customerId}>
          <Link
            href={`/admin/directory/${c.customerId}`}
            className="flex items-center justify-between gap-4 rounded-xl px-2 py-2.5 transition-colors hover:bg-glass-inset"
          >
            <div className="min-w-0">
              <p className="truncate text-sm text-foreground">{c.name}</p>
              <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
                {c.trip ? (
                  <>
                    <TripRef tripRef={c.trip.ref} />
                    <span className="truncate">
                      {[
                        c.trip.startsAt ? dayWords(c.trip.startsAt, c.trip.timezone, now) : null,
                        tripsWord(c.trips),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </>
                ) : (
                  "No trips yet"
                )}
              </p>
            </div>
            {c.trip ? <StageBadge stage={c.trip.stage} className="shrink-0" /> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
