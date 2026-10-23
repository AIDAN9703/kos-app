import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { formatBoatWhen } from "@/features/trips/trip-presentation";
import type { AdminUserProfile, UserTripRow } from "@/features/users/user.types";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { GlassPanel } from "@/shared/admin/components/glass";

function Section({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count: number;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <GlassPanel
      title={title}
      aside={
        <span className="flex items-center gap-3">
          {action}
          <span className="text-[11px] tabular-nums text-muted-foreground">{count}</span>
        </span>
      }
      className="gap-1 overflow-hidden px-0 pb-1 pt-4 [&>div:first-child]:px-5"
    >
      {children}
    </GlassPanel>
  );
}

function TripList({ rows, empty, showCustomer = false }: { rows: UserTripRow[]; empty: string; showCustomer?: boolean }) {
  if (rows.length === 0) return <p className="px-5 pb-5 pt-2 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul>
      {rows.map((t) => (
        <li key={t.tripId} className="border-b border-border last:border-b-0">
          <Link href={`/admin/trips/${t.tripId}`} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-muted/50">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-foreground">
                <span className="tabular-nums text-muted-foreground">{t.tripRef}</span>
                {" · "}
                {showCustomer ? t.customerName : (t.boatName ?? "No boat")}
                {showCustomer && t.boatName ? <span className="text-muted-foreground"> · {t.boatName}</span> : null}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {t.startsAt && t.endsAt ? formatBoatWhen(t.startsAt, t.endsAt, t.timezone, { year: true }) : "No date yet"}
                {t.totalCents > 0 ? ` · ${formatCentsAsCurrency(t.totalCents)}` : ""}
                {t.balanceCents > 0 ? ` · ${formatCentsAsCurrency(t.balanceCents)} owed` : ""}
              </p>
            </div>
            <StageBadge stage={t.stage} className="shrink-0" />
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** What the person is connected to: trips they work, owners they're in, their own trips. */
export function UserRecords({ user }: { user: AdminUserProfile }) {
  const isStaff = user.roles.includes("admin") || user.roles.includes("broker");

  return (
    <div className="space-y-4">
      {isStaff ? (
        <Section
          title="Open trips assigned to them"
          count={user.assignedTotal}
          action={
            user.assignedTotal > user.assignedTrips.length ? (
              <Link
                href={`/admin/trips?staff=${user.id}`}
                className="text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                See all
              </Link>
            ) : null
          }
        >
          <TripList rows={user.assignedTrips} empty="No open trips assigned to them." showCustomer />
        </Section>
      ) : null}
      {user.owners.length > 0 ? (
        <Section title="Owner of" count={user.owners.length}>
          <ul>
            {user.owners.map((owner) => (
              <li key={owner.accountId} className="border-b border-border last:border-b-0">
                <Link href={`/admin/owners/${owner.accountId}`} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-muted/50">
                  <span className="min-w-0 flex-1 truncate text-sm text-foreground">{owner.accountName}</span>
                  <span className="text-xs text-muted-foreground">
                    {owner.role === "OWNER" ? "Owner" : "Manager"} · {owner.boatCount} {owner.boatCount === 1 ? "boat" : "boats"}
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      <Section
        title="Their trips"
        count={user.tripsTotal}
        action={
          user.customerId ? (
            <Link
              href={`/admin/customers/${user.customerId}`}
              className="text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Customer record
            </Link>
          ) : null
        }
      >
        <TripList
          rows={user.trips}
          empty={
            user.customerId || user.emailVerified
              ? "No trips booked on this account."
              : "No trips yet. Trips booked with this email show here once they verify it."
          }
        />
      </Section>
    </div>
  );
}
