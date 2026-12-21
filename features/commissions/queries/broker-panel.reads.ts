import type { Queryable } from "@/database/client";
import { listClientRowsOfBroker } from "@/features/customers/queries/clients.reads";
import { holdsAdminPortal } from "@/shared/lib/auth/permissions";
import type { CommissionTotals } from "@/shared/money";
import type { BrokerPanelVM } from "../commissions.types";
import { notEarning } from "../domain/broker-rates";
import { owedWords } from "../domain/commission-words";
import { getBroker, loginRoles } from "./brokers.reads";
import { loadBrokerTotals, owedOf } from "./commission-lines.reads";

const NONE: CommissionTotals = {
  estimateCents: 0,
  owedCents: 0,
  payableCents: 0,
  paidThisYearCents: 0,
};

/** The person page's Clients tab lists this many, as its Trips tab does. */
const LISTED = 50;

/**
 * The Broker panel on a broker's person page (BrokerPanelVM): their rate and
 * Zelle, owed and paid this year by the rule Money > Commissions and their
 * Earnings use (loadBrokerTotals), and their clients. `userId` is the record's login
 * (null: none, and no panel). Whether a panel shows, and how, is `show`. The
 * money is all here: the person page's door blanks it for a viewer without
 * commission:view-all (brokerPanelFor).
 */
export async function loadBrokerPanel(
  q: Queryable,
  o: { brokerId: string; userId: string | null },
  now: Date
): Promise<BrokerPanelVM> {
  const record = await getBroker(q, o.brokerId);
  const roles = o.userId ? await loginRoles(q, o.userId) : [];
  const why = record
    ? notEarning({
        isTeam: record.isTeam,
        userId: record.userId,
        loginIsAdmin: holdsAdminPortal(roles),
      })
    : null;

  const totals = (await loadBrokerTotals(q, { brokerId: o.brokerId }, now)).get(o.brokerId) ?? NONE;
  const clients = await listClientRowsOfBroker(q, o, now, LISTED);

  const owed = owedOf(totals);
  const show: BrokerPanelVM["show"] =
    !record || o.userId === null || record.userId !== o.userId
      ? null
      : !roles.includes("broker")
        ? owed > 0 || totals.paidThisYearCents > 0
          ? "former"
          : null
        : why !== null
          ? "team"
          : "earns";

  return {
    brokerId: o.brokerId,
    show,
    money: true,
    rateBps: record?.defaultCommissionBps ?? null,
    zelleContact: record?.zelleContact ?? null,
    notEarning: why,
    totals,
    owedCents: owed,
    owedLine: owedWords(totals),
    paidThisYearCents: totals.paidThisYearCents,
    clientCount: clients.total,
    clients: clients.rows,
  };
}
