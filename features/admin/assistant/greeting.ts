import { minutesAfterLocalMidnight, TEAM_TIMEZONE } from "@/shared/domain/local-time";

const NOON = 12 * 60;
const FIVE_PM = 17 * 60;

/** "Good morning", by the team's clock wherever the server is. */
export function greetingAt(now: Date): string {
  const minutes = minutesAfterLocalMidnight(now, TEAM_TIMEZONE);
  if (minutes < NOON) return "Good morning";
  return minutes < FIVE_PM ? "Good afternoon" : "Good evening";
}
