import { UserFacingError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import { syncExternalCalendarFlow } from "./sync-external-calendar.flow";

/**
 * After commit, pulls the calendar's events right away, so staff see them
 * without waiting for the hourly import. A feed that fails is recorded on the
 * calendar, whose row shows it; anything else goes to the after-commit log.
 */
export function syncAfterCommit(ctx: Ctx, calendarId: string): void {
  ctx.after(async () => {
    try {
      await syncExternalCalendarFlow(calendarId);
    } catch (error) {
      if (!(error instanceof UserFacingError)) throw error;
    }
  });
}
