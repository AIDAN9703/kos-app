#!/usr/bin/env tsx
/**
 * Puts `dev` live: `main` moves forward to `dev`, and Vercel builds the live site from it.
 *
 *   npm run release              shows what goes live, asks, releases, waits for the live build
 *   npm run release -- --yes     the same without the question (Aidan asked for it in words)
 *   npm run release -- --check   shows what would go live and whether it is ready; changes nothing
 *
 * It releases what GitHub has on `dev`, never what is only on this machine, and only once
 * that commit passed the checks and built as the dev site (scripts/release.rules.ts). It
 * needs no branch switch and a clean folder isn't required: `main` is moved on GitHub.
 *
 * Migrations need no step of their own: the live build applies what is pending before the
 * new code serves a page (`build:deploy`, `migrate.ts deploy`). So the code that is live
 * runs on the new tables for a few minutes: a migration only adds. The ones that take
 * something away are listed before the question.
 */

import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { readiness, repoSlug, takesAway, type CommitReport } from "./release.rules";

/** Vercel's status on a commit for this project, among those of other projects on the repository. */
const VERCEL_PROJECT = "kos-yachts";
const LIVE_SITE = "https://www.kosyachts.com";
const POLL_MS = 30_000;
const WAIT_MS = 10 * 60_000;

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class Stop extends Error {}

async function github<T>(path: string): Promise<T> {
  const response = await fetch(`https://api.github.com/repos/${path}`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "release-script" },
  });
  if (!response.ok) {
    throw new Stop(
      `GitHub answered ${response.status} when asked about the commit. Try again in a while, ` +
        "or look at the commit on GitHub and pass --unchecked."
    );
  }
  return (await response.json()) as T;
}

type VercelStatus = { context: string; state: string; updated_at: string };

/** Vercel's newest status for this project on the commit. */
async function vercelStatus(repo: string, sha: string): Promise<VercelStatus | undefined> {
  const { statuses } = await github<{ statuses: VercelStatus[] }>(`${repo}/commits/${sha}/status`);
  return statuses.find((status) => status.context.includes(VERCEL_PROJECT));
}

async function report(repo: string, sha: string): Promise<CommitReport> {
  const { check_runs } = await github<{
    check_runs: { name: string; conclusion: string | null }[];
  }>(`${repo}/commits/${sha}/check-runs`);
  return {
    checks: check_runs.find((run) => run.name === "checks")?.conclusion,
    build: (await vercelStatus(repo, sha))?.state,
  };
}

/** Waits for the checks and the dev site's build, up to ten minutes. */
async function untilReady(repo: string, sha: string) {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const state = readiness(await report(repo, sha));
    if (state.is === "ready") return;
    if (state.is === "stop") throw new Stop(`${state.why} Nothing was released.`);
    if (Date.now() > deadline) {
      throw new Stop(`Not ready after ten minutes: ${state.why}. Nothing was released.`);
    }
    console.log(`  waiting: ${state.why}`);
    await sleep(POLL_MS);
  }
}

/** The migrations between the two commits, each with its statements that take something away. */
function migrations(from: string, to: string): { file: string; takesAway: string[] }[] {
  const files = git("diff", "--name-only", "--diff-filter=A", from, to, "--", "database/migrations")
    .split("\n")
    .filter((file) => file.endsWith(".sql"));
  return files.map((file) => ({
    file: file.replace("database/migrations/", ""),
    takesAway: takesAway(git("show", `${to}:${file}`)),
  }));
}

async function main() {
  const { values } = parseArgs({
    options: {
      yes: { type: "boolean", default: false },
      check: { type: "boolean", default: false },
      unchecked: { type: "boolean", default: false },
    },
  });

  const repo = repoSlug(git("remote", "get-url", "origin"));
  if (!repo) throw new Stop("origin isn't a GitHub repository.");
  git("fetch", "origin", "--quiet");
  const dev = git("rev-parse", "origin/dev");
  const live = git("rev-parse", "origin/main");

  if (dev === live) {
    console.log("Nothing to release: the live site already has everything on dev.");
    return;
  }
  if (git("merge-base", live, dev) !== live) {
    throw new Stop("main has commits that dev doesn't. Bring them into dev first.");
  }

  const commits = git("log", "--reverse", "--format=%s", `${live}..${dev}`).split("\n");
  console.log(`Going live (${commits.length} change${commits.length === 1 ? "" : "s"}):`);
  for (const subject of commits) console.log(`  - ${subject}`);

  const changes = migrations(live, dev);
  if (changes.length > 0) {
    console.log("\nDatabase changes the live build applies first:");
    for (const change of changes) {
      console.log(`  - ${change.file}`);
      for (const statement of change.takesAway) console.log(`      TAKES AWAY: ${statement}`);
    }
    if (changes.some((change) => change.takesAway.length > 0)) {
      console.log(
        "  The code that is live now runs on these for a few minutes. Release only if it no longer uses what is taken away."
      );
    }
  }

  const unpushed = Number(git("rev-list", "--count", "origin/dev..dev"));
  if (unpushed > 0) {
    console.log(`\nNot in this release: ${unpushed} commit(s) on this machine that aren't pushed.`);
  }

  console.log("");
  if (values.unchecked) console.log("Skipping the checks, as asked.");
  else {
    console.log("Checks and the dev site's build:");
    await untilReady(repo, dev);
    console.log("  passed");
  }
  if (values.check) {
    console.log("\nReady. Nothing was changed (--check).");
    return;
  }

  if (!values.yes) {
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await prompt.question('\nType "release" to put this live: ');
    prompt.close();
    if (answer.trim().toLowerCase() !== "release") throw new Stop("Nothing was released.");
  }

  const before = await vercelStatus(repo, dev);
  git("push", "origin", `${dev}:refs/heads/main`);
  // This machine's own main follows, unless it's the branch checked out here.
  if (git("rev-parse", "--abbrev-ref", "HEAD") !== "main") {
    git("fetch", "origin", "main:main", "--quiet");
  }
  console.log(`\nReleased. main is at ${dev.slice(0, 8)}. Vercel is building the live site:`);

  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    await sleep(POLL_MS);
    const now = await vercelStatus(repo, dev);
    const fresh = now && now.updated_at !== before?.updated_at;
    if (fresh && now.state === "success") {
      console.log(`  Live: ${LIVE_SITE}`);
      return;
    }
    if (fresh && (now.state === "failure" || now.state === "error")) {
      throw new Stop(
        "The live build failed, so the live site is still the version before. " +
          "A database change in this release may already be applied; it only added. See the build on Vercel."
      );
    }
    if (Date.now() > deadline) {
      throw new Stop(`Still building after ten minutes. Look at ${LIVE_SITE} and at Vercel.`);
    }
    console.log("  building...");
  }
}

main().catch((error) => {
  console.error(error instanceof Stop ? error.message : error);
  process.exitCode = 1;
});
