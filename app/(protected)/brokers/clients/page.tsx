import type { Metadata } from "next";
import { getMyClients } from "@/features/customers/clients.data";
import { ClientsScreen } from "@/features/customers/components/ClientsScreen";
import { pageError } from "@/features/trips/components/trip-page/page-errors";

export const metadata: Metadata = { title: "Clients · Broker portal" };

const PATH = "/brokers/clients";

/**
 * The broker's Clients (PORTALS 5.1, rule 13.3): their own guests, with how
 * to reach them, their trips with the broker and whether they've paid, and
 * Add client. Behind customer:view; the pill shows only for a broker who
 * adds clients. A retired broker who opens it sees their clients without
 * Add client; anyone with no clients, an empty list.
 */
export default async function BrokerClientsPage() {
  const vm = await getMyClients().catch(pageError(PATH));
  return <ClientsScreen vm={vm} now={new Date()} />;
}
