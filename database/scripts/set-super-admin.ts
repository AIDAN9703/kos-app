#!/usr/bin/env tsx
/**
 * Makes a login a super admin, or takes it away. Once only super admins can
 * give the role (team:manage), the first ones come from here.
 *
 *   npx tsx database/scripts/set-super-admin.ts <email>            DATABASE_URL; never the prod host
 *   npx tsx database/scripts/set-super-admin.ts <email> --remove   takes super admin away (admin stays)
 *
 * A super admin is stored with admin ("admin,superadmin"), so giving it adds
 * both. Taking it away keeps admin, and is refused for the last active super
 * admin. The change is on the person's Activity as a role change by the
 * system, the way the Access row logs one (recordRoleChange). Roles are read
 * on every request, so it applies on their next click.
 *
 * It refuses the prod host, and with PROD_DATABASE_URL unset it can't tell,
 * so it refuses then too. It prints the host only, never the URL.
 */

import { parseArgs } from "node:util";
import { config } from "dotenv";
import { Client, type ClientConfig } from "pg";

config({ path: ".env.local", quiet: true });

const NEON_DOMAIN = ".neon.tech";
const ROLE_LABELS: Record<string, string> = { admin: "Admin", superadmin: "Super admin" };

class Refusal extends Error {}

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

function directUrl(envName: string): URL {
  const value = process.env[envName];
  if (!value) throw new Refusal(`${envName} is not set.`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Refusal(`${envName} is not a valid URL.`);
  }
  url.hostname = directHost(url.hostname);
  return url;
}

function readCli(argv: string[]): { email: string; remove: boolean; url: URL } {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { remove: { type: "boolean", default: false } },
    allowPositionals: true,
  });
  const [email, ...extra] = positionals;
  if (!email || !email.includes("@"))
    throw new Refusal("Pass the login's email: set-super-admin.ts <email> [--remove].");
  if (extra.length > 0) throw new Refusal(`Unexpected arguments: ${extra.join(" ")}`);

  const url = directUrl("DATABASE_URL");
  if (!process.env.PROD_DATABASE_URL) {
    throw new Refusal("PROD_DATABASE_URL is not set, so the prod host can't be ruled out.");
  }
  if (sameEndpoint(url.hostname, directUrl("PROD_DATABASE_URL").hostname)) {
    throw new Refusal("DATABASE_URL points at the prod host. This script is for the trial only.");
  }
  return { email: email.trim(), remove: values.remove, url };
}

/** Neon's sslmode and channel_binding, said in pg's terms (as the migration runner does). */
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

/** The roles that mean something, sorted, as recordRoleChange logs them ("customer" is what's left). */
function held(roles: string[]): string[] {
  return [...new Set(roles.map((role) => role.trim()))]
    .filter((role) => role !== "" && role !== "customer")
    .sort();
}

async function main() {
  const { email, remove, url } = readCli(process.argv.slice(2));
  console.log(
    remove
      ? `Taking super admin from ${email} on ${url.hostname}`
      : `Making ${email} a super admin on ${url.hostname}`
  );

  const client = new Client(clientConfig(url));
  await client.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ id: string; role: string | null }>(
      `SELECT id, role FROM "user" WHERE lower(email) = lower($1) FOR UPDATE`,
      [email]
    );
    const user = rows[0];
    if (!user) throw new Refusal(`No login has the email ${email}.`);

    const before = held((user.role ?? "").split(","));
    if (before.includes("superadmin") !== remove) {
      await client.query("ROLLBACK");
      console.log(`Nothing to do: ${email} ${remove ? "isn't" : "is already"} a super admin.`);
      return;
    }
    if (remove) {
      const others = await client.query(
        `SELECT 1 FROM "user"
         WHERE id <> $1 AND banned IS NOT TRUE AND 'superadmin' = ANY(string_to_array(role, ','))
         LIMIT 1`,
        [user.id]
      );
      if (others.rowCount === 0) throw new Refusal(`${email} is the last super admin.`);
    }

    const after = remove
      ? before.filter((role) => role !== "superadmin")
      : held([...before, "admin", "superadmin"]);
    await client.query(`UPDATE "user" SET role = $2, updated_at = now() WHERE id = $1`, [
      user.id,
      after.length > 0 ? after.join(",") : "customer",
    ]);
    const changed = remove ? ["superadmin"] : after.filter((role) => !before.includes(role));
    const summary = `Roles changed: ${remove ? "removed" : "added"} ${changed.map((role) => ROLE_LABELS[role]).join(", ")}`;
    await client.query(
      `INSERT INTO event (subject_user_id, type, actor_kind, channel, summary, before, after)
       VALUES ($1, 'user.roles_changed', 'SYSTEM', 'system:set-super-admin script', $2, $3, $4)`,
      [user.id, summary, { roles: before }, { roles: after }]
    );
    await client.query("COMMIT");
    console.log(
      `Done. Roles were ${before.join(",") || "customer"}, now ${after.join(",") || "customer"}.`
    );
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
