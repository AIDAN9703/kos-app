import type { AutomationJob, AutomationStep } from "@/features/settings/settings.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";

const STATE_CHIP: Record<
  "ok" | "failed" | "running" | "waiting" | "late",
  { label: string; className: string }
> = {
  ok: { label: "OK", className: "bg-success-soft text-success ring-success/40" },
  late: { label: "Late", className: "bg-warning-soft text-warning ring-warning/40" },
  failed: {
    label: "Failed",
    className: "bg-destructive-soft text-destructive ring-destructive/40",
  },
  running: { label: "Running", className: "bg-info-soft text-info ring-info/40" },
  waiting: {
    label: "Not run",
    className: "bg-glass-strong text-muted-foreground ring-glass-border",
  },
};

function StateChip({ state }: { state: keyof typeof STATE_CHIP }) {
  const chip = STATE_CHIP[state];
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset",
        chip.className
      )}
    >
      {chip.label}
    </span>
  );
}

function StepRow({ step }: { step: AutomationStep }) {
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-1 border-t border-glass-border py-2.5">
      <p className="min-w-40 flex-1 text-sm text-foreground sm:w-56 sm:flex-none">{step.label}</p>
      <p className="min-w-0 flex-1 basis-40 text-[13px] leading-5 text-muted-foreground">
        {step.error ??
          (step.counts.length > 0
            ? step.counts.join(" · ")
            : step.state === "waiting"
              ? ""
              : "Nothing to do")}
      </p>
      <StateChip state={step.state} />
    </li>
  );
}

/** "Every 15 minutes · Last ran Mon, Oct 26, 12:44 AM ET · Next Mon, Oct 26, 1:00 AM ET" */
function runLine(job: AutomationJob): string {
  return [
    job.schedule || null,
    job.lastRun ? `Last ran ${job.lastRun.startedLabel}` : "Hasn't run yet",
    job.nextRunLabel ? `Next ${job.nextRunLabel}` : "Not scheduled here",
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Settings > Automations (PORTALS 10.3): each scheduled job's last run, its
 * result, what every step did, and the next run. Nobody has to watch it:
 * failures and late jobs go to the bell. Off production nothing runs on a
 * schedule, so there's no next run.
 */
export function AutomationsList({ jobs }: { jobs: AutomationJob[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      {jobs.map((job) => (
        <GlassPanel
          key={job.job}
          title={job.title}
          aside={
            job.lastRun || job.late ? (
              <span className="flex items-center gap-1.5">
                {job.late ? <StateChip state="late" /> : null}
                {job.lastRun ? <StateChip state={job.lastRun.state} /> : null}
              </span>
            ) : null
          }
        >
          <p className="text-[13px] leading-5 text-muted-foreground">{runLine(job)}</p>
          {job.lastRun ? (
            <ul className="flex flex-col">
              {job.steps.map((step) => (
                <StepRow key={step.name} step={step} />
              ))}
            </ul>
          ) : null}
        </GlassPanel>
      ))}
    </div>
  );
}
