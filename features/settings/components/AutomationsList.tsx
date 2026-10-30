import type { AutomationJob, AutomationStep } from "@/features/settings/settings.types";
import { automationStacks, automationsSummary } from "@/features/settings/domain/automations";
import { GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";

/** The states worth a chip. A run or a step that went fine has none: the line at the top says so. */
const STATE_CHIP: Record<
  "failed" | "running" | "waiting" | "late",
  { label: string; className: string }
> = {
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
  const said =
    step.error ??
    (step.counts.length > 0
      ? step.counts.join(" · ")
      : step.state === "ok"
        ? "Nothing to do"
        : null);
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-1 border-t border-glass-border py-2.5">
      <p className="min-w-40 flex-1 text-sm text-foreground sm:w-56 sm:flex-none">{step.label}</p>
      <p
        className={cn(
          "min-w-0 flex-1 basis-40 text-[13px] leading-5",
          step.error ? "text-destructive" : "text-muted-foreground"
        )}
      >
        {said}
      </p>
      {step.state === "ok" ? null : <StateChip state={step.state} />}
    </li>
  );
}

/** "Every 15 minutes · Last ran Mon, Oct 26, 12:44 AM ET · Next Mon, Oct 26, 1:00 AM ET" */
function runLine(job: AutomationJob): string {
  return [
    job.schedule || null,
    job.lastRun ? `Last ran ${job.lastRun.startedLabel}` : "Hasn't run yet",
    job.nextRunLabel ? `Next ${job.nextRunLabel}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function JobPanel({ job }: { job: AutomationJob }) {
  const run = job.lastRun?.state;
  return (
    <GlassPanel
      title={job.title}
      aside={
        job.late || (run && run !== "ok") ? (
          <span className="flex items-center gap-1.5">
            {job.late ? <StateChip state="late" /> : null}
            {run && run !== "ok" ? <StateChip state={run} /> : null}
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
  );
}

/**
 * Settings > Automations (PORTALS 10.3): one line on how the jobs are
 * doing, then each scheduled job's last run, what every step did, and the
 * next run. Nobody has to watch it: failures and late jobs go to the bell.
 * Off production nothing runs on a schedule, so there's no next run.
 *
 * From xl, two stacks of about the same height, so a long job leaves no
 * hole. Below it the stacks dissolve (display: contents) into one column
 * and each job takes its place in the registry's order again (CSS order).
 */
export function AutomationsList({
  jobs,
  scheduled,
}: {
  jobs: AutomationJob[];
  scheduled: boolean;
}) {
  const problem = jobs.some((j) => j.late || (j.lastRun && j.lastRun.state !== "ok"));
  return (
    <div className="flex flex-col gap-5">
      <p className={cn("text-sm", problem ? "text-foreground" : "text-muted-foreground")}>
        {automationsSummary(jobs, scheduled)}
      </p>
      <div className="flex flex-col gap-5 xl:grid xl:grid-cols-2 xl:items-start">
        {automationStacks(jobs).map((stack, i) => (
          <div key={i} className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-5">
            {stack.map(({ job, place }) => (
              <div key={job.job} className="min-w-0" style={{ order: place }}>
                <JobPanel job={job} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
