import Image from "next/image";

import { Monogram } from "@/features/profile/components/Monogram";
import { ProfileCard } from "@/features/profile/components/ProfileCard";
import type { MyTripVM } from "@/features/trips/my-trips.types";

/**
 * Who's at the helm: the captain's first name, photo and years once one is
 * assigned, else the promise of one. A trip of several boats names each
 * boat's captain.
 */
export function CaptainCard({
  boats,
  className,
}: {
  boats: MyTripVM["boats"];
  className?: string;
}) {
  const several = boats.length > 1;
  const anyAssigned = boats.some((b) => b.captain !== null);
  return (
    <ProfileCard title={several ? "Your captains" : "Your captain"} className={className}>
      <ul className="space-y-4">
        {boats.map((boat) => (
          <li key={boat.tripBoatId} className="flex items-center gap-4">
            {boat.captain ? (
              <Monogram name={boat.captain.firstName} src={boat.captain.photo} size={56} />
            ) : (
              <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-primary">
                <Image
                  src="/icons/transparent-white-newer-logo.png"
                  alt=""
                  width={32}
                  height={32}
                  className="w-8"
                />
              </span>
            )}
            <div className="min-w-0">
              <p className="text-base font-semibold text-primary">
                {boat.captain
                  ? `Captain ${boat.captain.firstName}`.trim()
                  : "Captain to be assigned"}
              </p>
              {boat.captain?.yearsExperience ? (
                <p className="text-[13px] text-slate-500">
                  {boat.captain.yearsExperience}{" "}
                  {boat.captain.yearsExperience === 1 ? "year" : "years"} on the water
                </p>
              ) : null}
              {several ? <p className="text-[13px] text-slate-500">{boat.name}</p> : null}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[15px] leading-6 text-slate-600">
        {anyAssigned
          ? "Every KOS Yachts charter has a licensed captain on board. Reach your captain through the team in Messages."
          : "We'll assign your licensed captain before the trip. Their name shows here."}
      </p>
    </ProfileCard>
  );
}
