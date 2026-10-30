import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { deleteSessionsExpiredBefore } from "../queries/sessions.writes";

/** A session this long past its expiry is gone for good: nobody can sign in with it. */
export const OLD_SESSION_DAYS = 30;

/** At most this many go per run; a backlog clears over the next days. */
export const OLD_SESSION_BATCH = 1000;

/** Sessions that expired before this are deleted. */
export function oldSessionCutoff(now: Date): Date {
  return new Date(now.getTime() - OLD_SESSION_DAYS * 86_400_000);
}

/**
 * Job clear-old-sessions (daily): deletes sessions that expired more than
 * OLD_SESSION_DAYS ago, at most OLD_SESSION_BATCH a run, in one statement.
 * Better Auth deletes an expired session only when its cookie comes back,
 * so the rest (and the IP address and browser they hold) would otherwise
 * stay for ever. An expired session can't sign anyone in, so nobody is
 * signed out. Safe to repeat.
 */
export const clearOldSessions: UseCase<Record<string, never>, { cleared: number }> = async (
  ctx
) => {
  if (ctx.actor.kind !== "CRON" && ctx.actor.kind !== "SYSTEM") {
    throw new AccessDenied("Only the scheduled job clears old sessions.", 403);
  }
  const cleared = await deleteSessionsExpiredBefore(
    ctx.tx,
    oldSessionCutoff(ctx.now),
    OLD_SESSION_BATCH
  );
  return { cleared };
};
