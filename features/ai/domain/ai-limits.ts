import { startOfLocalDay, TEAM_TIMEZONE, teamToday } from "@/shared/domain/local-time";
import type { AiFeature, AiOutcome } from "@/shared/domain/values";

/** How often the AI may be asked in a day, on the team's clock. */
export const AI_DAILY_LIMITS: Record<AiFeature, { person: number; company: number }> = {
  STUDIO: { person: 30, company: 100 },
  AGENT: { person: 60, company: 200 },
};

/** Turned away, so it costs nobody a try, unless it had used tokens by then (countAiUses). */
export const UNCOUNTED_OUTCOMES = ["BUSY", "FAILED"] as const satisfies readonly AiOutcome[];

export function atDailyLimit(
  feature: AiFeature,
  used: { person: number; company: number }
): boolean {
  const limit = AI_DAILY_LIMITS[feature];
  return used.person >= limit.person || used.company >= limit.company;
}

/** When the limits last started over: midnight on the team's clock. */
export const limitsSince = (now: Date): Date => startOfLocalDay(teamToday(now), TEAM_TIMEZONE);
