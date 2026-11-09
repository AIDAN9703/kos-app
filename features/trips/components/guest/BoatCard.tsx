import Link from "next/link";

import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { ProfileCard } from "@/features/profile/components/ProfileCard";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { Button } from "@/shared/components/ui/button";

/** Each boat on the trip: its photo, name, size and year, and its page. */
export function BoatCard({ boats, className }: { boats: MyTripVM["boats"]; className?: string }) {
  return (
    <ProfileCard title={boats.length > 1 ? "Your boats" : "Your boat"} className={className}>
      <ul className="space-y-4">
        {boats.map((boat) => (
          <li
            key={boat.tripBoatId}
            className="flex items-center gap-4 border-t border-slate-200/80 pt-4 first:border-t-0 first:pt-0"
          >
            <BoatPhoto
              src={boat.image}
              alt={boat.name}
              sizes="96px"
              className="size-24 shrink-0 rounded-xl"
            />
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold text-primary">{boat.name}</p>
              <p className="mt-0.5 text-[13px] text-slate-500">{boatFacts(boat)}</p>
              <Button asChild variant="soft" size="pill" className="mt-3">
                <Link href={`/boats/${boat.boatId}`}>View boat</Link>
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </ProfileCard>
  );
}

/** "30 ft · Up to 12 guests · 2022": the parts the listing has. */
function boatFacts(boat: MyTripVM["boats"][number]): string {
  return [
    boat.lengthFt > 0 ? `${boat.lengthFt} ft` : null,
    boat.capacity > 0 ? `Up to ${boat.capacity} ${boat.capacity === 1 ? "guest" : "guests"}` : null,
    boat.yearBuilt ? String(boat.yearBuilt) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
