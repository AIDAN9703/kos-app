import Link from "next/link";
import { licenseExpiryDay } from "@/features/profiles/captain-license";
import { Badge, type BadgeTone } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import type { CaptainSummary } from "../../profile.types";
import { Section } from "../Section";
import { StatStrip } from "./StatStrip";
import { UpcomingAssignments } from "./UpcomingAssignments";

const STATUS_COPY: Record<
  CaptainSummary["profile"]["status"],
  { label: string; tone: BadgeTone; note?: string }
> = {
  ACTIVE: { label: "Active", tone: "success" },
  PENDING: {
    label: "Under review",
    tone: "warning",
    note: "The team is verifying your details. You'll be assignable once that's done.",
  },
  INACTIVE: { label: "Inactive", tone: "neutral" },
  ON_LEAVE: { label: "On leave", tone: "neutral" },
  SUSPENDED: { label: "Suspended", tone: "destructive" },
};

/** "Jan 22, 2027": the day the license runs out, as staff picked it. */
function licenseDayLabel(at: Date): string {
  const [y, m, d] = licenseExpiryDay(at).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** A captain's standing with KOS and the booked trips they're assigned to. */
export function CaptainDashboard({ summary }: { summary: CaptainSummary }) {
  const { profile, upcoming, completedCount } = summary;
  const status = STATUS_COPY[profile.status];
  const completed = Math.max(completedCount, profile.totalTripsCompleted ?? 0);
  // The license type says which ("USCG Master"); a profile with none but the USCG flag reads "USCG licensed".
  const license = profile.licenseType || (profile.uscgLicensed ? "USCG licensed" : null);

  return (
    <div className="space-y-12">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={status.tone}>{status.label}</Badge>
          {license ? <Badge>{license}</Badge> : null}
          {profile.licenseExpiry ? (
            <span className="text-meta text-muted-foreground">
              License runs out {licenseDayLabel(profile.licenseExpiry)}
            </span>
          ) : null}
        </div>
        {status.note ? <p className="text-body text-muted-foreground">{status.note}</p> : null}
        {profile.licenseExpiry ? null : (
          <p className="text-body text-muted-foreground">
            Your license expiry isn&apos;t on file yet. The team adds it before you go on a trip.
          </p>
        )}
      </div>

      <StatStrip
        stats={[
          { label: "Upcoming trips", value: upcoming.length },
          { label: "Trips completed", value: completed },
        ]}
      />

      <Section id="assignments" title="Your upcoming trips">
        <UpcomingAssignments trips={upcoming} />
      </Section>

      <p className="text-meta text-muted-foreground">
        Need to update your license or availability?{" "}
        <Button asChild variant="link" size="sm">
          <Link href="/contact">Contact the team</Link>
        </Button>
      </p>
    </div>
  );
}
