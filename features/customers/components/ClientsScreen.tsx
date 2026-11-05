"use client";

import { useEffect, useState } from "react";
import { CELL, HEAD } from "@/features/trips/components/board/list-table";
import { PaidView } from "@/features/trips/components/shared/PaidView";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { TripRef } from "@/features/trips/components/shared/TripRef";
import { dayWords } from "@/features/trips/components/shared/when-words";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPage, GlassPanel, ListTitle } from "@/shared/admin/components/glass";
import { cn, formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import type { ClientRow, ClientsVM } from "../customer.types";
import { AddClientSheet } from "./AddClientSheet";

/**
 * A broker's Clients (PORTALS 5.1, rule 13.3): their own guests, by name.
 * Each row has how to reach them (the email and phone copy on click), how
 * many trips they have with the broker, their next trip (or else their
 * last) with its stage, opening it, and whether the guest has paid on it,
 * in the Trips list's words. Never commission. The title's + opens Add
 * client for a broker who adds clients; the client just added, or found,
 * is lit and scrolled to. On a phone each client is a block.
 */

/** The columns' widths; the trip takes the rest. */
const COLS = { client: "w-[36%]", trips: "w-[5.5rem]", paid: "w-[7rem]" };

function Contact({ client }: { client: ClientRow }) {
  const phone = client.phone ? formatPhoneNumberForDisplay(client.phone) : null;
  if (!client.email && !phone) {
    return <span className="block text-xs text-muted-foreground">No email or phone</span>;
  }
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
      {client.email ? (
        <CopyableText value={client.email} label="email" className="min-w-0" />
      ) : null}
      {phone ? <CopyableText value={phone} label="phone" className="shrink-0" /> : null}
    </span>
  );
}

/** The next or last trip: its ref (opening it) and stage, then the day and the boat. */
function TripCell({ trip, now }: { trip: ClientRow["trip"]; now: Date }) {
  if (!trip) return <span className="text-sm text-muted-foreground">No trips yet</span>;
  const when = [trip.startsAt ? dayWords(trip.startsAt, trip.timezone, now) : null, trip.boatName]
    .filter(Boolean)
    .join(" · ");
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="flex flex-wrap items-center gap-2">
        <TripRef tripRef={trip.ref} href={`/brokers/trips/${trip.tripId}`} />
        <StageBadge stage={trip.stage} />
      </span>
      {when ? <span className="truncate text-[13px] text-muted-foreground">{when}</span> : null}
    </span>
  );
}

const trips = (n: number) => `${n} trip${n === 1 ? "" : "s"}`;

function ClientsTable({
  clients,
  now,
  lit,
}: {
  clients: ClientRow[];
  now: Date;
  lit: string | null;
}) {
  const rowTone = (c: ClientRow) =>
    cn(
      "border-b border-glass-border transition-colors last:border-b-0",
      c.customerId === lit && "bg-primary/10"
    );
  return (
    <GlassPanel flush>
      {/* Phones: a block per client. */}
      <ul className="md:hidden">
        {clients.map((c) => (
          <li
            key={c.customerId}
            id={`client-card-${c.customerId}`}
            className={cn(rowTone(c), "flex flex-col gap-2.5 px-5 py-4")}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-[15px] font-semibold text-foreground">
                {c.name}
              </span>
              <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                {trips(c.trips)}
              </span>
            </div>
            <Contact client={c} />
            <div className="flex items-start justify-between gap-3">
              <TripCell trip={c.trip} now={now} />
              {c.trip ? <PaidView paid={c.trip.paid} /> : null}
            </div>
          </li>
        ))}
      </ul>

      {/* From md: the table. */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[720px] table-fixed text-sm">
          <colgroup>
            <col className={COLS.client} />
            <col className={COLS.trips} />
            <col />
            <col className={COLS.paid} />
          </colgroup>
          <thead className="bg-glass-solid">
            <tr className="border-b border-glass-border">
              <th scope="col" className={HEAD}>
                Client
              </th>
              <th scope="col" className={HEAD}>
                Trips
              </th>
              <th scope="col" className={HEAD}>
                Next or last trip
              </th>
              <th scope="col" className={HEAD}>
                Paid
              </th>
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => (
              <tr key={c.customerId} id={`client-${c.customerId}`} className={rowTone(c)}>
                <td className={CELL}>
                  <span className="block truncate font-semibold text-foreground" title={c.name}>
                    {c.name}
                  </span>
                  <Contact client={c} />
                </td>
                <td className={cn(CELL, "tabular-nums text-foreground")}>{c.trips}</td>
                <td className={CELL}>
                  <TripCell trip={c.trip} now={now} />
                </td>
                <td className={CELL}>
                  <PaidView paid={c.trip?.paid ?? null} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </GlassPanel>
  );
}

export function ClientsScreen({ vm, now }: { vm: ClientsVM; now: Date }) {
  const [adding, setAdding] = useState(false);
  const [lit, setLit] = useState<string | null>(null);

  // The client just added or found: scrolled to once their row is on the page.
  const litShown = lit !== null && vm.clients.some((c) => c.customerId === lit);
  useEffect(() => {
    if (!litShown) return;
    for (const id of [`client-${lit}`, `client-card-${lit}`]) {
      document.getElementById(id)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [lit, litShown]);

  return (
    <GlassPage>
      <div className="flex flex-wrap items-center gap-2.5 pb-5">
        <ListTitle
          title="Clients"
          add={vm.canAdd ? { label: "New client", onClick: () => setAdding(true) } : undefined}
        />
      </div>
      {vm.clients.length > 0 ? (
        <ClientsTable clients={vm.clients} now={now} lit={lit} />
      ) : vm.canAdd ? (
        <EmptyState title="No clients yet">
          Add one with the + button. A new guest you make a trip or a lead for becomes your client
          too.
        </EmptyState>
      ) : (
        <EmptyState title="No clients">This login doesn&apos;t take clients.</EmptyState>
      )}
      {vm.canAdd ? (
        <AddClientSheet open={adding} onOpenChange={setAdding} onAdded={setLit} />
      ) : null}
    </GlassPage>
  );
}
