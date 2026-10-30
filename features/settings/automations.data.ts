import "server-only";

import { db } from "@/database/client";
import { latestJobRuns } from "@/features/jobs/queries/job-runs.reads";
import { JOBS } from "@/features/jobs/registry";
import { cronsRunHere } from "@/features/jobs/schedule";
import { buildAutomations } from "@/features/settings/domain/automations";
import type { AutomationJob } from "@/features/settings/settings.types";
import { assertCan } from "@/shared/lib/utils/auth-utils";

/**
 * Settings > Automations (admins, settings:edit): each scheduled job's last
 * run, with its steps in the order they run (the registry's), and when it
 * runs next. `scheduled`: whether the schedule runs the jobs here at all
 * (production only). Read-only.
 */
export async function listAutomations(): Promise<{ jobs: AutomationJob[]; scheduled: boolean }> {
  await assertCan({ settings: ["edit"] });
  const runs = await latestJobRuns(db);
  const jobs = Object.entries(JOBS).map(([name, steps]) => ({
    name,
    steps: steps.map((s) => s.name),
  }));
  const scheduled = cronsRunHere();
  return { jobs: buildAutomations(jobs, runs, { now: new Date(), scheduled }), scheduled };
}
