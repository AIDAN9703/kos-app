import type { Metadata } from "next";
import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { requireCrew } from "@/shared/lib/utils/auth-utils";
import { PageHeader } from "@/features/profile/components/PageHeader";
import { UpcomingAssignments } from "@/features/profile/components/roles/UpcomingAssignments";
import { getMyCrewTrips } from "@/features/profile/profile.data";

export const metadata: Metadata = { title: "Crew trips" };

/** Crew only: requireCrew() sends everyone else to their own area. */
export default async function CrewTripsPage() {
  await requireSessionFor("/profile/crew");
  await requireCrew();
  const trips = await getMyCrewTrips();

  return (
    <div className="space-y-12">
      <PageHeader title="Crew trips" description="The charters you're on as crew." />
      <UpcomingAssignments trips={trips} />
    </div>
  );
}
