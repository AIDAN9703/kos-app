import type { AdminUserProfile } from "@/features/users/user.types";
import { formatCentsCompact } from "@/shared/lib/utils/money-utils";
import { formatDate } from "@/shared/lib/utils/general-utils";

/**
 * Four numbers across the top: booked trips, their value, the next and the
 * last trip (or their work, for staff and owners). The door counts and adds
 * up every booked trip, not only the ones listed below.
 */
export function UserStats({ user }: { user: AdminUserProfile }) {
  const { booked } = user;
  const isStaff = user.roles.includes("admin") || user.roles.includes("broker");
  const isOwner = user.owners.length > 0;

  const cells = [
    { label: "Trips", value: booked.trips.toLocaleString() },
    { label: "Booked value", value: formatCentsCompact(booked.valueCents) },
    { label: "Next trip", value: booked.nextAt ? formatDate(booked.nextAt) : "None" },
    isStaff
      ? { label: "Open trips assigned", value: user.assignedTotal.toLocaleString() }
      : isOwner
        ? { label: "Boats", value: user.owners.reduce((n, o) => n + o.boatCount, 0).toLocaleString() }
        : { label: "Last trip", value: booked.lastAt ? formatDate(booked.lastAt) : "None" },
  ];

  return (
    <div className="glass-panel grid grid-cols-2 overflow-hidden md:grid-cols-4">
      {cells.map((c) => (
        <div
          key={c.label}
          className="border-glass-border px-5 py-4 even:border-l [&:nth-child(n+3)]:border-t md:border-l md:first:border-l-0 md:[&:nth-child(n+3)]:border-t-0"
        >
          <p className="text-[11px] text-muted-foreground">{c.label}</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-foreground">{c.value}</p>
        </div>
      ))}
    </div>
  );
}
