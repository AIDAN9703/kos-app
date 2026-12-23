import { REDEMPTION, SHOW_CREDIT, type LoyaltySummary } from "../../loyalty";
import { ClubIllustration } from "./ClubIllustration";

const fmt = (n: number) => n.toLocaleString("en-US");

/**
 * The member's points, large, beside the Club's picture: the balance, what's
 * still pending from booked trips, any credit ready to use, and how far the
 * next block of credit is. Dollars show only with SHOW_CREDIT.
 */
export function PointsPanel({ loyalty }: { loyalty: LoyaltySummary }) {
  const { points, pendingPoints, creditAvailableDollars, pointsToNextCredit, progressPercent } =
    loyalty;

  return (
    <section
      aria-labelledby="points-title"
      className="grid items-center gap-6 rounded-card bg-muted px-6 py-8 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-10 sm:py-10"
    >
      <div>
        <h2 id="points-title" className="text-meta font-semibold text-muted-foreground">
          Your points
        </h2>
        <p className="mt-1 text-5xl font-semibold tracking-tight tabular-nums">{fmt(points)}</p>
        <p className="mt-2 text-body text-muted-foreground">
          {pendingPoints > 0
            ? `Plus ${fmt(pendingPoints)} on the way from your booked trips`
            : "Earned on completed charters"}
        </p>
        {SHOW_CREDIT && creditAvailableDollars > 0 ? (
          <p className="mt-3 text-body font-semibold">
            ${fmt(creditAvailableDollars)} of charter credit ready to use
          </p>
        ) : null}

        <div
          role="progressbar"
          aria-label="Points toward your next credit"
          aria-valuenow={progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="mt-6 h-2 max-w-sm overflow-hidden rounded-full bg-background"
        >
          <div
            className="h-full rounded-full bg-primary"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        <p className="mt-2 text-meta text-muted-foreground">
          {SHOW_CREDIT
            ? `${fmt(pointsToNextCredit)} points to your next $${REDEMPTION.creditDollars} credit`
            : `${fmt(pointsToNextCredit)} points to your next ${fmt(REDEMPTION.points)}`}
        </p>
      </div>

      <ClubIllustration className="mx-auto w-full max-w-72 sm:w-72" />
    </section>
  );
}
