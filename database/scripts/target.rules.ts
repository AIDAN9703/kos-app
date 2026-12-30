/**
 * Which database a script here may write to: one rule for all of them (the migration
 * runner, db:figures and the super admin script). No
 * database and no environment read here: each script passes its own in.
 */

const NEON_DOMAIN = ".neon.tech";

/** Prod is changed from the release branch only. */
export const PROD_BRANCH = "main";

export class Refusal extends Error {}

/** The direct host, without Neon's PgBouncer; lower case, no trailing dot. */
export function directHost(hostname: string): string {
  const [first, ...rest] = hostname.toLowerCase().replace(/\.$/, "").split(".");
  return [first.replace(/-pooler$/, ""), ...rest].join(".");
}

/**
 * Whether two hosts reach one database. Neon routes by the endpoint id in the first label,
 * so `ep-x-pooler.us-east-1.aws.neon.tech` and `ep-x.c-2.us-east-1.aws.neon.tech` are one
 * endpoint. Any other host is compared whole.
 */
export function sameEndpoint(a: string, b: string): boolean {
  const [hostA, hostB] = [directHost(a), directHost(b)];
  if (hostA.endsWith(NEON_DOMAIN) && hostB.endsWith(NEON_DOMAIN)) {
    return hostA.split(".")[0] === hostB.split(".")[0];
  }
  return hostA === hostB;
}

export type Env = Record<string, string | undefined>;

/** The variable's URL on its direct host. The refusals name the variable, never its value. */
export function directUrl(env: Env, name: string): URL {
  const value = env[name];
  if (!value) throw new Refusal(`${name} is not set.`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Refusal(`${name} is not a valid URL.`);
  }
  url.hostname = directHost(url.hostname);
  return url;
}

/**
 * The prod host typed back, and the release branch checked out. The refusals don't print
 * the host, so confirming stays a deliberate step. `toDo` ends the sentence "Pass
 * --confirm-prod=<prod host> to ...". `branch` is asked last.
 */
export function assertProdConfirmed(o: {
  host: string;
  confirmProd: string | undefined;
  branch: () => string;
  toDo: string;
}) {
  if (o.confirmProd === undefined)
    throw new Refusal(`Pass --confirm-prod=<prod host> to ${o.toDo}.`);
  if (!sameEndpoint(o.confirmProd.trim(), o.host)) {
    throw new Refusal("--confirm-prod doesn't match PROD_DATABASE_URL's host.");
  }
  const branch = o.branch();
  if (branch !== PROD_BRANCH)
    throw new Refusal(`Prod is changed from ${PROD_BRANCH} only (this is ${branch}).`);
}

/**
 * Any database but prod: the variable's URL, refused when it is the prod host, and refused
 * when PROD_DATABASE_URL is unset, since the prod host can't be ruled out then. `prodFlag`
 * is the flag that does run on prod (--prod, --live), named in the refusal.
 */
export function notProdUrl(env: Env, envName: string, prodFlag: string): URL {
  const url = directUrl(env, envName);
  if (!env.PROD_DATABASE_URL) {
    throw new Refusal("PROD_DATABASE_URL is not set, so the prod host can't be ruled out.");
  }
  if (sameEndpoint(url.hostname, directUrl(env, "PROD_DATABASE_URL").hostname)) {
    throw new Refusal(`${envName} is the prod database. Prod runs with ${prodFlag} only.`);
  }
  return url;
}

/**
 * Prod needs its flag, its host typed back and the release branch checked out. Any other
 * database is named by --url-env, or is `defaultEnv` when the script has one; a script
 * without one refuses a run that names no database. `branch` is asked only for prod.
 */
export function resolveTarget(o: {
  prod: boolean;
  urlEnv?: string;
  confirmProd?: string;
  env: Env;
  branch: () => string;
  /** Ends "Pass --confirm-prod=<prod host> to ...". */
  toDo: string;
  /** The flag that means prod. */
  prodFlag?: string;
  /** The variable used when --url-env isn't given; none means one must be named. */
  defaultEnv?: string;
  /** False where the script has no --url-env. */
  takesUrlEnv?: boolean;
}): { label: string; url: URL } {
  const prodFlag = o.prodFlag ?? "--prod";
  if (o.prod) {
    if (o.urlEnv !== undefined) {
      throw new Refusal(`${prodFlag} runs on PROD_DATABASE_URL; --url-env is for other databases.`);
    }
    const url = directUrl(o.env, "PROD_DATABASE_URL");
    assertProdConfirmed({
      host: url.hostname,
      confirmProd: o.confirmProd,
      branch: o.branch,
      toDo: o.toDo,
    });
    return { label: "prod", url };
  }
  if (o.confirmProd !== undefined) throw new Refusal(`--confirm-prod goes with ${prodFlag}.`);
  const envName = o.urlEnv ?? o.defaultEnv;
  if (envName === undefined) {
    throw new Refusal(
      `Name the database: --url-env <NAME>, or ${prodFlag} with --confirm-prod=<prod host>.`
    );
  }
  return { label: envName, url: notProdUrl(o.env, envName, prodFlag) };
}

/**
 * What a Vercel build does to its database (`migrate.ts deploy`, the first half of
 * `npm run build:deploy`). Only the production build of the release branch migrates: its
 * DATABASE_URL is the live database, and the new code is promoted after the build, so the
 * tables are ready before it serves a page. The dev site's build changes nothing: the
 * trial database is migrated by hand (`db:migrate:dev`). Outside Vercel's build it is
 * refused, so nobody runs it from a laptop.
 */
export function deployTarget(env: Env): { url: URL } | { skip: string } {
  if (env.VERCEL !== "1") {
    throw new Refusal("deploy runs in Vercel's build only. On this machine use dev or prod.");
  }
  if (env.VERCEL_ENV !== "production") {
    return { skip: `Not a production build (${env.VERCEL_ENV || "unknown"}): no database change.` };
  }
  const branch = env.VERCEL_GIT_COMMIT_REF;
  if (branch !== PROD_BRANCH) {
    throw new Refusal(
      `Prod is changed from ${PROD_BRANCH} only (this build is ${branch ? `of ${branch}` : "not of a branch"}).`
    );
  }
  return { url: directUrl(env, "DATABASE_URL") };
}
