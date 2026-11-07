import Link from "next/link";
import { licenseExpiryDay } from "@/features/profiles/captain-license";
import { cn } from "@/shared/lib/utils/general-utils";
import type { CaptainSummary } from "../../profile.types";
import { Section } from "../Section";
import { StatStrip } from "./StatStrip";
import { UpcomingAssignments } from "./UpcomingAssignments";

const STATUS_COPY: Record<
  CaptainSummary["profile"]["status"],
  { label: string; className: string; note?: string }
> = {
  ACTIVE: { label: "Active", className: "bg-success-soft text-success" },
  PENDING: {
    label: "Under review",
    className: "bg-warning-soft text-warning",
    note: "The team is verifying your details. You'll be assignable once that's done.",
  },
  INACTIVE: { label: "Inactive", className: "bg-muted text-muted-foreground" },
  ON_LEAVE: { label: "On leave", className: "bg-muted text-muted-foreground" },
  SUSPENDED: { label: "Suspended", className: "bg-destructive-soft text-destructive" },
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
    <div className="space-y-10">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", status.className)}
          >
            {status.label}
          </span>
          {license ? (
            <span className="rounded-full bg-gold-soft px-2.5 py-0.5 text-xs font-semibold text-gold-deep">
              {license}
            </span>
          ) : null}
          {profile.licenseExpiry ? (
            <span className="text-sm text-slate-500">
              License runs out {licenseDayLabel(profile.licenseExpiry)}
            </span>
          ) : null}
        </div>
        {status.note ? <p className="text-[15px] leading-7 text-slate-600">{status.note}</p> : null}
        {profile.licenseExpiry ? null : (
          <p className="text-[15px] leading-7 text-slate-600">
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

      <p className="text-sm leading-6 text-slate-500">
        Need to update your license or availability?{" "}
        <Link href="/contact" className="font-semibold text-primary hover:underline">
          Contact the team
        </Link>
        .
      </p>
    </div>
  );
}
