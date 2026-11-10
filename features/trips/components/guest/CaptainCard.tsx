import Image from "next/image";

import { Monogram } from "@/features/profile/components/Monogram";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";

/**
 * Who's at the helm, as a plain block: the captain's first name, photo and
 * years once one is assigned, else the promise of one. A trip of several
 * boats names each boat's captain.
 */
export function CaptainCard({
  boats,
  className,
}: {
  boats: MyTripVM["boats"];
  /** Layout only. */
  className?: string;
}) {
  const several = boats.length > 1;
  const anyAssigned = boats.some((b) => b.captain !== null);
  return (
    <div className={className}>
      <h3 className="text-lead font-semibold">{several ? "Your captains" : "Your captain"}</h3>
      <ul className="mt-4 flex flex-col gap-4">
        {boats.map((boat) => (
          <li key={boat.tripBoatId} className="flex items-center gap-4">
            {boat.captain ? (
              <Monogram name={boat.captain.firstName} src={boat.captain.photo} size="lg" />
            ) : (
              <Avatar size="lg">
                <AvatarFallback tone="plain">
                  <Image src="/icons/transparent-logo.png" alt="" width={24} height={24} />
                </AvatarFallback>
              </Avatar>
            )}
            <div className="min-w-0">
              <p className="text-body font-semibold">
                {boat.captain
                  ? `Captain ${boat.captain.firstName}`.trim()
                  : "Captain to be assigned"}
              </p>
              {boat.captain?.yearsExperience ? (
                <p className="text-meta text-muted-foreground">
                  {boat.captain.yearsExperience}{" "}
                  {boat.captain.yearsExperience === 1 ? "year" : "years"} on the water
                </p>
              ) : null}
              {several ? <p className="text-meta text-muted-foreground">{boat.name}</p> : null}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-body text-muted-foreground">
        {anyAssigned
          ? "Every KOS Yachts charter has a licensed captain on board. Reach your captain through the team in Messages."
          : "We'll assign your licensed captain before the trip. Their name shows here."}
      </p>
    </div>
  );
}
