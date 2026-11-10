import { cn } from "@/shared/lib/utils/general-utils";

/** Two- or three-up ruled stats at the top of the captain dashboard. */
export function StatStrip({ stats }: { stats: { label: string; value: string | number }[] }) {
  return (
    <dl
      className={cn(
        "grid divide-x divide-border border-y border-border",
        stats.length === 2 ? "grid-cols-2" : "grid-cols-3"
      )}
    >
      {stats.map((stat) => (
        <div
          key={stat.label}
          className="flex flex-col-reverse px-4 py-4 first:pl-0 last:pr-0 sm:px-6"
        >
          <dt className="mt-1 text-meta text-muted-foreground">{stat.label}</dt>
          <dd className="text-display font-semibold tabular-nums">{stat.value}</dd>
        </div>
      ))}
    </dl>
  );
}
