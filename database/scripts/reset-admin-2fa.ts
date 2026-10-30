#!/usr/bin/env tsx
/**
 * Turns off an account's two-factor when its owner has lost both the
 * authenticator app and the backup codes (rule 13.2, ARCHITECTURE risk 27).
 *
 *   npx tsx database/scripts/reset-admin-2fa.ts <email>                                 DATABASE_URL; never the prod host
 *   npx tsx database/scripts/reset-admin-2fa.ts <email> --prod --confirm-prod=<prod host>   PROD_DATABASE_URL
 *   npx tsx database/scripts/reset-admin-2fa.ts <email> --url-env <NAME>                   another env var
 *
 * In one transaction it deletes the account's two_factor row (and with it a
 * lock held until reset), clears the record of its recent code locks, sets
 * user.two_factor_enabled = false and signs the account out everywhere, so
 * no session keeps a step-up passed with the old factor. With
 * REQUIRE_ADMIN_2FA=1, the admin then signs in and sets two-factor up again
 * at /admin/two-factor.
 *
 * Guarded like the migration runner (database/scripts/migrate.ts): dev
 * refuses the prod host, and prod needs its host typed back. Unlike the
 * runner it doesn't ask for the release branch: it changes rows, not the
 * schema, so which code is checked out doesn't matter in a lockout. It
 * prints the host only, never the URL.
 */

import { parseArgs } from "node:util";
import { config } from "dotenv";
import { Client, type ClientConfig } from "pg";

config({ path: ".env.local", quiet: true });

const NEON_DOMAIN = ".neon.tech";

class Refusal extends Error {}

type Target = { label: string; url: URL; host: string };

/** The direct host, without Neon's PgBouncer; lower case, no trailing dot. */
function directHost(hostname: string): string {
  const [first, ...rest] = hostname.toLowerCase().replace(/\.$/, "").split(".");
  return [first.replace(/-pooler$/, ""), ...rest].join(".");
}

/** Whether two hosts reach one database (Neon routes by the endpoint id in the first label). */
function sameEndpoint(a: string, b: string): boolean {
  const [hostA, hostB] = [directHost(a), directHost(b)];
  if (hostA.endsWith(NEON_DOMAIN) && hostB.endsWith(NEON_DOMAIN)) {
    return hostA.split(".")[0] === hostB.split(".")[0];
  }
  return hostA === hostB;
}

function directUrl(connectionString: string, envName: string): URL {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Refusal(`${envName} is not a valid URL.`);
  }
  url.hostname = directHost(url.hostname);
  return url;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Refusal(`${name} is not set.`);
  return value;
}

function prodHost(): string | null {
  const prod = process.env.PROD_DATABASE_URL;
  return prod ? directUrl(prod, "PROD_DATABASE_URL").hostname : null;
}

/** Prod needs its host typed back. The refusals don't print the host. */
function assertProdConfirmed(host: string, confirmProd: string | undefined, envName: string): void {
  if (confirmProd === undefined) {
    throw new Refusal(
      `${envName} is the prod database. Pass --confirm-prod=<prod host> to change it.`
    );
  }
  if (!sameEndpoint(confirmProd.trim(), host)) {
    throw new Refusal("--confirm-prod doesn't match PROD_DATABASE_URL's host.");
  }
}

function readCli(argv: string[]): { email: string; target: Target } {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      prod: { type: "boolean", default: false },
      "confirm-prod": { type: "string" },
      "url-env": { type: "string" },
    },
    allowPositionals: true,
  });
  const [email, ...extra] = positionals;
  if (!email || !email.includes("@"))
    throw new Refusal("Pass the account's email: reset-admin-2fa.ts <email>.");
  if (extra.length > 0) throw new Refusal(`Unexpected arguments: ${extra.join(" ")}`);
  if (values.prod && values["url-env"] !== undefined)
    throw new Refusal("Pass --prod or --url-env, not both.");

  const prod = prodHost();
  const isProd = (host: string) => prod != null && sameEndpoint(host, prod);

  if (values.prod) {
    if (!prod) throw new Refusal("PROD_DATABASE_URL is not set.");
    assertProdConfirmed(prod, values["confirm-prod"], "PROD_DATABASE_URL");
    return {
      email,
      target: {
        label: "prod",
        url: directUrl(requireEnv("PROD_DATABASE_URL"), "PROD_DATABASE_URL"),
        host: prod,
      },
    };
  }

  const envName = values["url-env"] ?? "DATABASE_URL";
  const url = directUrl(requireEnv(envName), envName);
  if (isProd(url.hostname)) {
    if (envName === "DATABASE_URL") {
      throw new Refusal(
        "DATABASE_URL points at the prod host. Use --prod --confirm-prod=<prod host>."
      );
    }
    assertProdConfirmed(url.hostname, values["confirm-prod"], envName);
  }
  return {
    email,
    target: { label: envName === "DATABASE_URL" ? "dev" : envName, url, host: url.hostname },
  };
}

/** Neon's sslmode and channel_binding, said in pg's terms (as the runner does). */
function clientConfig(url: URL): ClientConfig {
  const clean = new URL(url);
  const sslmode = clean.searchParams.get("sslmode");
  const channelBinding = clean.searchParams.get("channel_binding");
  clean.searchParams.delete("sslmode");
  clean.searchParams.delete("channel_binding");
  return {
    connectionString: clean.toString(),
    ssl: sslmode != null && sslmode !== "disable",
    enableChannelBinding: channelBinding === "require" || channelBinding === "prefer",
  };
}

async function main() {
  const { email, target } = readCli(process.argv.slice(2));
  console.log(`Resetting two-factor for ${email} on ${target.label} (${target.host})`);

  const client = new Client(clientConfig(target.url));
  await client.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ id: string; role: string; two_factor_enabled: boolean }>(
      `SELECT id, role, two_factor_enabled FROM "user" WHERE lower(email) = lower($1) FOR UPDATE`,
      [email.trim()]
    );
    const user = rows[0];
    if (!user) throw new Refusal(`No account has the email ${email}.`);

    const factors = await client.query(`DELETE FROM two_factor WHERE user_id = $1`, [user.id]);
    await client.query(
      `UPDATE "user" SET two_factor_enabled = false, updated_at = now() WHERE id = $1`,
      [user.id]
    );
    const sessions = await client.query(`DELETE FROM session WHERE user_id = $1`, [user.id]);
    // The record of recent code locks (auth.ts recordStepUpLock), so a fresh start counts from zero.
    await client.query(`DELETE FROM auth_verification WHERE identifier = $1`, [
      `two-factor-lock:${user.id}`,
    ]);
    await client.query("COMMIT");

    const roles = user.role.split(",").map((role) => role.trim());
    console.log(
      [
        `Done. Two-factor ${user.two_factor_enabled ? "was on" : "was already off"}`,
        `(${factors.rowCount ?? 0} two-factor row${factors.rowCount === 1 ? "" : "s"} removed),`,
        `and ${sessions.rowCount ?? 0} session${sessions.rowCount === 1 ? "" : "s"} signed out.`,
      ].join(" ")
    );
    if (!roles.includes("admin")) console.log("Note: this account isn't an admin.");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  if (error instanceof Refusal) console.error(`Refused: ${error.message}`);
  else console.error(error instanceof Error ? `Failed: ${error.message}` : error);
  process.exitCode = 1;
});
