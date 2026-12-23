import { clicksCounted, shareWords } from "@/features/marketing/domain/campaign-results";
import type { CampaignResults } from "@/features/marketing/marketing.types";

/** The thin gold bar under a number: how much of its track it fills, 0 to 100. */
export function RateBar({ percent }: { percent: number }) {
  return (
    <span aria-hidden className="block h-1 overflow-hidden rounded-full bg-chart-muted">
      {percent > 0 ? (
        <span
          className="block h-full min-w-1 rounded-full bg-highlight"
          style={{ width: `${Math.min(100, percent)}%` }}
        />
      ) : null}
    </span>
  );
}

/**
 * How many of the people who got an email did something with it: the share, the count beside it,
 * and a thin gold bar, so a column of them compares at a glance. `n` null: nobody is counting.
 */
export function Rate({ n, of }: { n: number | null; of: number }) {
  if (n === null) return <span className="text-sm text-muted-foreground">Not tracked</span>;
  return (
    <span className="block w-24">
      <span className="flex items-baseline justify-between gap-2 tabular-nums">
        <span className="text-sm font-semibold">{shareWords(n, of)}</span>
        <span className="text-xs text-muted-foreground">{n.toLocaleString("en-US")}</span>
      </span>
      <span className="mt-1.5 block">
        <RateBar percent={of > 0 ? (n / of) * 100 : 0} />
      </span>
    </span>
  );
}

/** What there is no number for yet, in a table. */
export function NoNumber() {
  return <span className="text-sm text-muted-foreground">—</span>;
}

/** A campaign's open or click rate, in a table: a dash until it has results. */
export function ResultRate({
  results: r,
  of,
}: {
  results: CampaignResults | null;
  of: "opened" | "clicked";
}) {
  return r ? <Rate n={clicksCounted(r) ? r[of] : null} of={r.delivered} /> : <NoNumber />;
}
