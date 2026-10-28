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
 * runs next. Read-only.
 */
export async function listAutomations(): Promise<AutomationJob[]> {
  await assertCan({ settings: ["edit"] });
  const runs = await latestJobRuns(db);
  const jobs = Object.entries(JOBS).map(([name, steps]) => ({ name, steps: steps.map((s) => s.name) }));
  return buildAutomations(jobs, runs, { now: new Date(), scheduled: cronsRunHere() });
}
