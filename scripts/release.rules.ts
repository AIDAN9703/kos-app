/**
 * The rules of a release (`npm run release`, scripts/release.ts): when `dev` may go live,
 * and what in a migration deserves a second look. No git and no network here.
 */

/** GitHub's word on one commit: the `checks` workflow's run and Vercel's build of the dev site. */
export type CommitReport = {
  /** The conclusion of the check run named `checks`: "success", "failure", …; null while it runs or before it starts. */
  checks: string | null | undefined;
  /** The state of Vercel's status for this project: "success", "pending", "failure", "error"; undefined before it is posted. */
  build: string | undefined;
};

export type Readiness =
  | { is: "ready" }
  /** Not finished yet: ask again shortly. */
  | { is: "wait"; why: string }
  /** It won't become ready by waiting. */
  | { is: "stop"; why: string };

/**
 * `dev` goes live once its newest commit passed the checks and built as the dev site.
 * A run a newer push cancelled says nothing about this commit, so it counts as failed here:
 * the newest commit is the one asked about.
 */
export function readiness(report: CommitReport): Readiness {
  if (report.checks && report.checks !== "success") {
    return { is: "stop", why: `The checks ended as "${report.checks}" on GitHub.` };
  }
  if (report.build === "failure" || report.build === "error") {
    return { is: "stop", why: "The dev site's build failed on Vercel." };
  }
  if (report.checks !== "success") return { is: "wait", why: "the checks are still running" };
  if (report.build !== "success") return { is: "wait", why: "the dev site is still building" };
  return { is: "ready" };
}

/**
 * The statements of a migration that take something away or reshape it. A release applies
 * its migrations a few minutes before the new code is live, so the live code must still
 * work on them: one that only adds is always safe, and each of these is worth a look
 * (does the code that is live now still use it?).
 */
export function takesAway(sql: string): string[] {
  return sql
    .split(/-->\s*statement-breakpoint|;\s*\n/)
    .map((statement) =>
      statement
        .replace(/^\s*--.*$/gm, "")
        .replace(/\s+/g, " ")
        .trim()
    )
    .filter((statement) =>
      /\b(DROP (TABLE|COLUMN|TYPE|SCHEMA|INDEX)|RENAME (TO|COLUMN)|ALTER COLUMN \S+ (SET DATA )?TYPE|ALTER COLUMN \S+ SET NOT NULL|TRUNCATE|DELETE FROM)\b/i.test(
        statement
      )
    )
    .map((statement) => (statement.length > 110 ? `${statement.slice(0, 107)}...` : statement));
}

/** "owner/name" from a GitHub remote URL, https or ssh; null for anything else. */
export function repoSlug(remoteUrl: string): string | null {
  const match = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(remoteUrl.trim());
  return match ? match[1] : null;
}
