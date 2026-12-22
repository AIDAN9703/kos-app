"use client";

import { useEffect } from "react";
import Link from "next/link";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import type { BrokerRatesVM } from "../commissions.types";
import { rateLine } from "../domain/broker-rates";

/**
 * Broker rates on Money > Commissions (PORTALS 9.9), read-only: each broker
 * who can earn (an outside broker who signs in, and isn't an admin) with
 * their usual rate, by Zelle, and an older record with no login while it's
 * still owed something. Each name opens the broker's page, where a super
 * admin sets the rate. A booked trip keeps the rate it was booked at.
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
        <EmptyLine>No brokers yet. Add one from Directory: + then Broker.</EmptyLine>
      </GlassPanel>
    );
  }
  return (
    <GlassPanel
      title="Broker rates"
      rows
      aside={<span className="text-[13px] text-muted-foreground">Set on their page</span>}
    >
      {rates.brokers.map((b) => (
        <Link
          key={b.brokerId}
          href={b.href}
          className="-mx-2 flex flex-col gap-0.5 rounded-xl border-b border-border px-2 py-4 transition-colors last:border-b-0 hover:bg-glass-inset"
        >
          <span className="truncate text-[15px] font-medium text-foreground">{b.name}</span>
          <span className="text-[13px] text-muted-foreground tabular-nums">{rateLine(b)}</span>
        </Link>
      ))}
    </GlassPanel>
  );
}
