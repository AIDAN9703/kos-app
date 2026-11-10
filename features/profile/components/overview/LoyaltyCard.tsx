"use client";

import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/shared/components/ui/dialog";
import { POINTS_PER_DOLLAR, REDEMPTION, type LoyaltySummary } from "../../loyalty";
import { ProfileCard } from "../ProfileCard";

const fmt = (n: number) => n.toLocaleString("en-US");

/**
 * KOS Points as a plain section: the balance, what's pending, progress to
 * the next block of charter credit, and "How it works" for the explainer.
 */
export function LoyaltyCard({ loyalty }: { loyalty: LoyaltySummary }) {
  const { points, pendingPoints, creditAvailableDollars, pointsToNextCredit, progressPercent } =
    loyalty;

  return (
    <ProfileCard id="points" title="KOS Points" aside={<PointsInfoDialog loyalty={loyalty} />}>
      <p className="text-display font-semibold tabular-nums">{fmt(points)}</p>
      <p className="text-meta text-muted-foreground">
        {pendingPoints > 0
          ? `+${fmt(pendingPoints)} pending from booked trips`
          : "Earned on completed charters"}
      </p>

      <div
        role="progressbar"
        aria-label="Points toward your next credit"
        aria-valuenow={progressPercent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-4 h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-700"
          style={{ width: `${progressPercent}%` }}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-meta">
        <span className="text-muted-foreground">
          {fmt(pointsToNextCredit)} points to your next ${REDEMPTION.creditDollars} credit
        </span>
        {creditAvailableDollars > 0 ? (
          <span className="font-semibold">${fmt(creditAvailableDollars)} credit available</span>
        ) : null}
      </div>
    </ProfileCard>
  );
}

function PointsInfoDialog({ loyalty }: { loyalty: LoyaltySummary }) {
  const steps = [
    {
      title: "Earn",
      body: `${POINTS_PER_DOLLAR} point for every $1 you pay on a charter. Points land once the trip is complete. Booked trips show as pending.`,
    },
    {
      title: "Redeem",
      body: `Every ${fmt(REDEMPTION.points)} points is worth $${REDEMPTION.creditDollars} off a future charter. Tell your concierge when you book and they'll apply it.`,
    },
    {
      title: "Keep sailing",
      body: "Your points never expire while your account is active.",
    },
  ];

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="link" size="sm">
          How it works
        </Button>
      </DialogTrigger>
      <DialogContent className="gap-6 sm:max-w-md">
        <DialogHeader className="space-y-2 text-left">
          <DialogTitle>How KOS Points work</DialogTitle>
          <DialogDescription>
            Every charter you take with us earns points toward credit on your next one.
          </DialogDescription>
        </DialogHeader>

        <ol className="flex flex-col gap-4">
          {steps.map((step, i) => (
            <li key={step.title} className="flex gap-3">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-meta font-semibold">
                {i + 1}
              </span>
              <div>
                <p className="text-body font-semibold">{step.title}</p>
                <p className="mt-0.5 text-meta text-muted-foreground">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="flex items-baseline justify-between gap-4 rounded-control bg-muted px-4 py-3 text-meta">
          <span className="whitespace-nowrap text-muted-foreground">Your balance</span>
          <span className="font-semibold tabular-nums">
            {fmt(loyalty.points)} points
            {loyalty.creditAvailableDollars > 0
              ? `, $${fmt(loyalty.creditAvailableDollars)} credit`
              : ""}
          </span>
        </div>

        <DialogFooter className="gap-3 sm:items-center sm:justify-between sm:space-x-0">
          <p className="text-caption text-muted-foreground">
            Adjusted for refunds and cancellations. Credit has no cash value.
          </p>
          <DialogClose asChild>
            <Button className="shrink-0">Got it</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
