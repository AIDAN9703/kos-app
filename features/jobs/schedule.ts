/**
 * Whether vercel.json's schedule runs the jobs here. Vercel Cron calls them on
 * production deployments only (PORTALS 10.6); anywhere else a job runs only
 * when someone calls it by hand, so a quiet job isn't late and has no next
 * run. Settings > Automations and Needs you's late-job rows ask this.
 */
export function cronsRunHere(): boolean {
  return process.env.VERCEL_ENV === "production";
}
