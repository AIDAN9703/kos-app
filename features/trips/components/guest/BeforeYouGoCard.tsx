import type { ReactNode } from "react";

import { ProfileCard } from "@/features/profile/components/ProfileCard";
import type { MyTripVM } from "@/features/trips/my-trips.types";

/**
 * What to know before the day: the captain, fuel when it's included, the
 * gratuity (not included, rule 4.3), the boat's own rules, and when the trip
 * details arrive.
 */
export function BeforeYouGoCard({ trip, className }: { trip: MyTripVM; className?: string }) {
  const several = trip.boats.length > 1;
  const fuel = trip.boats.length > 0 && trip.boats.every((b) => b.fuelIncluded);
  const rules = trip.boats.filter((b) => b.rules?.trim());
  return (
    <ProfileCard title="Before you go" className={className}>
      <dl className="-my-3 [&>div:first-child]:border-t-0">
        <Row label="Captain included">A licensed captain runs every KOS Yachts charter.</Row>
        {fuel ? <Row label="Fuel">Fuel is included.</Row> : null}
        <Row label="Gratuity">{trip.gratuityNote}</Row>
        {rules.map((boat) => (
          <Row key={boat.tripBoatId} label={several ? `Rules on ${boat.name}` : "Boat rules"}>
            <span className="whitespace-pre-line">{boat.rules?.trim()}</span>
          </Row>
        ))}
        <Row label="Trip details">
          Your dock, captain and what to bring arrive by email 48 hours before you sail.
        </Row>
      </dl>
    </ProfileCard>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-t border-slate-200/80 py-3">
      <dt className="text-[13px] text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-[15px] leading-6 text-slate-800">{children}</dd>
    </div>
  );
}
