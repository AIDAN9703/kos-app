const MINUTE_MS = 60_000;

/**
 * The busy_time row for a stretch of a boat's time (rule 10.1). Only the end
 * is padded, by the boat's turnaround, so two rows never double the gap; the
 * exclusion constraint guards [startsAt, busyUntil).
 */
export function busyWindow(
  startsAt: Date,
  endsAt: Date,
  turnaroundMinutes: number
): { startsAt: Date; endsAt: Date; busyUntil: Date } {
  if (!(endsAt.getTime() > startsAt.getTime())) {
    throw new RangeError("A busy time has to end after it starts");
  }
  if (!Number.isSafeInteger(turnaroundMinutes) || turnaroundMinutes < 0) {
    throw new RangeError(
      `turnaroundMinutes must be a whole number, 0 or more, got ${turnaroundMinutes}`
    );
  }
  return {
    startsAt: new Date(startsAt.getTime()),
    endsAt: new Date(endsAt.getTime()),
    busyUntil: new Date(endsAt.getTime() + turnaroundMinutes * MINUTE_MS),
  };
}
