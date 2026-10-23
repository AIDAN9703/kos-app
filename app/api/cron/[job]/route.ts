import { NextRequest, NextResponse } from "next/server";
import { runScheduledJob } from "@/features/jobs/jobs.data";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";

// node-ical (calendar-sync) relies on Node APIs; keep this off the edge runtime.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// One route serves every job, and owner-payouts needs up to 5 minutes (ARCHITECTURE 8).
export const maxDuration = 300;

/**
 * GET /api/cron/[job]
 * Vercel Cron (vercel.json): tick, daily, calendar-sync, marketing-sync and
 * owner-payouts. A run with a failed step answers 500, so it shows as failed
 * in Vercel's cron log; the body says which step and why.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ job: string }> }) {
  try {
    const { job } = await params;
    const outcome = await runScheduledJob(job, request.headers.get("authorization"));
    return NextResponse.json(outcome, { status: outcome.ok ? 200 : 500 });
  } catch (error) {
    return apiErrorFrom(error, "Scheduled job failed");
  }
}
