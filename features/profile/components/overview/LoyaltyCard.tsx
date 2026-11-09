"use client";

import { Info } from "lucide-react";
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
 * KOS Points as a slim card: the balance, what's pending, progress to the
 * next block of charter credit, and "How it works" for the program explainer.
 */
export function LoyaltyCard({ loyalty }: { loyalty: LoyaltySummary }) {
  const { points, pendingPoints, creditAvailableDollars, pointsToNextCredit, progressPercent } =
    loyalty;

  return (
    <ProfileCard id="points" title="KOS Points" aside={<PointsInfoDialog loyalty={loyalty} />}>
      <p className="text-2xl font-bold tabular-nums tracking-tight text-primary">{fmt(points)}</p>
      <p className="text-[13px] text-slate-500">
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
        className="mt-4 h-1.5 overflow-hidden rounded-full bg-slate-100"
      >
        <div
          className="h-full rounded-full bg-gold transition-[width] duration-700"
          style={{ width: `${progressPercent}%` }}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[13px]">
        <span className="text-slate-500">
          {fmt(pointsToNextCredit)} points to your next ${REDEMPTION.creditDollars} credit
        </span>
        {creditAvailableDollars > 0 ? (
          <span className="font-semibold text-gold-deep">
            ${fmt(creditAvailableDollars)} credit available
          </span>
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
        <button
          type="button"
          className="-my-2 inline-flex min-h-10 items-center gap-1 text-[13px] font-semibold text-primary underline-offset-4 hover:underline"
        >
          <Info className="h-3.5 w-3.5" />
          How it works
        </button>
      </DialogTrigger>
      <DialogContent className="w-[calc(100%-2rem)] gap-6 rounded-2xl border-gray-200 bg-white p-6 text-slate-900 sm:max-w-md sm:rounded-2xl sm:p-7">
        <DialogHeader className="space-y-2 text-left">
          <DialogTitle className="text-xl font-bold tracking-tight text-primary">
            How KOS Points work
          </DialogTitle>
          <DialogDescription className="text-[15px] leading-6 text-slate-600">
            Every charter you take with us earns points toward credit on your next one.
          </DialogDescription>
        </DialogHeader>

        <ol className="space-y-4">
          {steps.map((step, i) => (
            <li key={step.title} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gold-soft text-sm font-bold text-gold-deep">
                {i + 1}
              </span>
              <div>
                <p className="font-semibold text-primary">{step.title}</p>
                <p className="mt-0.5 text-sm leading-6 text-slate-600">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="flex items-baseline justify-between gap-4 rounded-xl bg-slate-50 px-4 py-3 text-sm">
          <span className="whitespace-nowrap text-slate-600">Your balance</span>
          <span className="font-semibold tabular-nums text-primary">
            {fmt(loyalty.points)} points
            {loyalty.creditAvailableDollars > 0
              ? ` · $${fmt(loyalty.creditAvailableDollars)} credit`
              : ""}
          </span>
        </div>

        <DialogFooter className="gap-3 sm:items-center sm:justify-between sm:space-x-0">
          <p className="text-xs leading-5 text-slate-500">
            Adjusted for refunds and cancellations. Credit has no cash value.
          </p>
          <DialogClose asChild>
            <Button size="pill" className="shrink-0 px-6">
              Got it
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
