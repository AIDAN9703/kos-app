import type { ReactNode } from "react";

import { ProfileCard } from "@/features/profile/components/ProfileCard";
import type { MyTripVM } from "@/features/trips/my-trips.types";

/**
 * What to know before the day, as a plain list: the captain, fuel when it's
 * included, the gratuity (not included, rule 4.3), the boat's own rules, and
 * when the trip details arrive.
 */
export function BeforeYouGoCard({ trip, className }: { trip: MyTripVM; className?: string }) {
  const several = trip.boats.length > 1;
  const fuel = trip.boats.length > 0 && trip.boats.every((b) => b.fuelIncluded);
  const rules = trip.boats.filter((b) => b.rules?.trim());
  return (
    <ProfileCard title="Before you go" className={className}>
      <ul className="flex flex-col gap-4">
        <Item label="Captain and crew selection included">
          Before you board, we send a list of licensed captains and crew for your charter.
        </Item>
        {fuel ? <Item label="Fuel">Fuel is included.</Item> : null}
        <Item label="Gratuity">{trip.gratuityNote}</Item>
        {rules.map((boat) => (
          <Item key={boat.tripBoatId} label={several ? `Rules on ${boat.name}` : "Boat rules"}>
            <span className="whitespace-pre-line">{boat.rules?.trim()}</span>
          </Item>
        ))}
        <Item label="Trip details">
          Where to meet and what to bring arrive by email 48 hours before you sail.
        </Item>
      </ul>
    </ProfileCard>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <li className="text-body">
      <p className="font-semibold">{label}</p>
      <p className="text-muted-foreground">{children}</p>
    </li>
  );
}
