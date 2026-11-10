import Link from "next/link";

import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { ProfileCard } from "@/features/profile/components/ProfileCard";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { Button } from "@/shared/components/ui/button";

/** Each boat on the trip: its photo, name, size and year, how many it takes, and its page. */
export function BoatCard({ boats, className }: { boats: MyTripVM["boats"]; className?: string }) {
  return (
    <ProfileCard title={boats.length > 1 ? "Your boats" : "Your boat"} className={className}>
      <ul className="flex flex-col gap-4">
        {boats.map((boat) => {
          const specs = [
            boat.lengthFt > 0 ? `${boat.lengthFt} ft` : null,
            boat.yearBuilt ? String(boat.yearBuilt) : null,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <li key={boat.tripBoatId} className="flex items-center gap-4">
              <BoatPhoto
                src={boat.image}
                alt={boat.name}
                sizes="80px"
                className="size-20 shrink-0 rounded-thumb"
              />
              <div className="min-w-0 flex-1">
                <p className="text-body font-semibold">{boat.name}</p>
                {specs ? <p className="text-meta text-muted-foreground">{specs}</p> : null}
                {boat.capacity > 0 ? (
                  <p className="text-meta text-muted-foreground">
                    Up to {boat.capacity} {boat.capacity === 1 ? "guest" : "guests"}
                  </p>
                ) : null}
                <Button asChild variant="link" size="sm" className="mt-1">
                  <Link href={`/boats/${boat.boatId}`}>View boat</Link>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </ProfileCard>
  );
}
