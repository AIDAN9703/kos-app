#!/usr/bin/env tsx
/**
 * Makes a login a super admin, or takes it away. Once only super admins can
 * give the role (team:manage), the first ones come from here: on the trial, and
 * on prod at the cutover, where refunds, owner pay, settings and the team all
 * wait for one.
 *
 *   npx tsx database/scripts/set-super-admin.ts <email>                                 DATABASE_URL; never the prod host
 *   npx tsx database/scripts/set-super-admin.ts <email> --remove                        takes super admin away (admin stays)
 *   npx tsx database/scripts/set-super-admin.ts <email> --prod --confirm-prod=<host>    PROD_DATABASE_URL, from main
 *   ... --dry-run                                                                       shows who would change, changes nothing
 *
 * A super admin is stored with admin ("admin,superadmin"), so giving it adds
 * both, and takes off Operations, Finance or Marketing, which stand alone on
 * a login (it says so). Taking it away keeps admin, and is refused for the
 * last active super admin. The change is on the person's Activity as a role change by the
 * system, the way the Access row logs one (recordRoleChange). Roles are read
 * on every request, so it applies on their next click.
 *
 * The login must exist already: the person signs in once first. Before it
 * changes anything it prints who it found and their roles before and after,
 * and at the end the active super admins.
 *
 * Without --prod it refuses the prod host, and with PROD_DATABASE_URL unset it
 * can't tell, so it refuses then too. Prod needs --prod, its host typed back
 * and main checked out, as db:migrate:prod and db:figures. It prints
 * the host only, never the URL.
 */

import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { config } from "dotenv";
import { Client, type ClientConfig } from "pg";
import { Refusal, held, resolveTarget, roleChange, storedRoles } from "./set-super-admin.rules";

config({ path: ".env.local", quiet: true });

type Cli = { email: string; remove: boolean; dryRun: boolean; label: string; url: URL };

function gitBranch(): string {
  return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" }).trim();
}

function readCli(argv: string[]): Cli {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      remove: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      prod: { type: "boolean", default: false },
      "confirm-prod": { type: "string" },
    },
    allowPositionals: true,
  });
  const [email, ...extra] = positionals;
  if (!email || !email.includes("@"))
    throw new Refusal(
      "Pass the login's email: set-super-admin.ts <email> [--remove] [--dry-run] [--prod --confirm-prod=<host>]."
    );
  if (extra.length > 0) throw new Refusal(`Unexpected arguments: ${extra.join(" ")}`);

  const target = resolveTarget({
    prod: values.prod,
    confirmProd: values["confirm-prod"],
    env: process.env,
    branch: gitBranch,
  });
  return { email: email.trim(), remove: values.remove, dryRun: values["dry-run"], ...target };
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

/** The active super admins' emails, for the last line. */
async function activeSuperAdmins(client: Client): Promise<string[]> {
  const { rows } = await client.query<{ email: string }>(
    `SELECT email FROM "user"
     WHERE banned IS NOT TRUE AND 'superadmin' = ANY(string_to_array(role, ','))
     ORDER BY lower(email)`
  );
  return rows.map((row) => row.email);
}

async function main() {
  const { email, remove, dryRun, label, url } = readCli(process.argv.slice(2));
  const where = `${url.hostname} (${label}${dryRun ? ", dry run" : ""})`;
  console.log(
    remove
      ? `Taking super admin from ${email} on ${where}`
      : `Making ${email} a super admin on ${where}`
  );

  const client = new Client(clientConfig(url));
  await client.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{
      id: string;
      name: string | null;
      email: string;
      role: string | null;
      banned: boolean | null;
    }>(
      `SELECT id, name, email, role, banned FROM "user" WHERE lower(email) = lower($1) FOR UPDATE`,
      [email]
    );
    const user = rows[0];
    if (!user) throw new Refusal(`No login has the email ${email}.`);
    const who = `${user.name?.trim() || "(no name)"} <${user.email}>${user.banned ? ", deactivated" : ""}`;

    const change = roleChange(user.role, remove);
    if (!change) {
      await client.query("ROLLBACK");
      console.log(`Login: ${who}. Roles: ${storedRoles(held((user.role ?? "").split(",")))}.`);
      console.log(`Nothing to do: ${email} ${remove ? "isn't" : "is already"} a super admin.`);
      console.log(`Active super admins: ${(await activeSuperAdmins(client)).join(", ") || "none"}`);
      return;
    }
    const { before, after } = change;
    console.log(`Login: ${who}. Roles: ${storedRoles(before)} -> ${change.stored}.`);
    if (change.note) console.log(change.note);
    if (remove) {
      const others = await client.query(
        `SELECT 1 FROM "user"
         WHERE id <> $1 AND banned IS NOT TRUE AND 'superadmin' = ANY(string_to_array(role, ','))
         LIMIT 1`,
        [user.id]
      );
      if (others.rowCount === 0) throw new Refusal(`${email} is the last super admin.`);
    }

    await client.query(`UPDATE "user" SET role = $2, updated_at = now() WHERE id = $1`, [
      user.id,
      change.stored,
    ]);
    await client.query(
      `INSERT INTO event (subject_user_id, type, actor_kind, channel, summary, before, after)
       VALUES ($1, 'user.roles_changed', 'SYSTEM', 'system:set-super-admin script', $2, $3, $4)`,
      [user.id, change.summary, { roles: before }, { roles: after }]
    );
    // Read inside the transaction, so a dry run lists them as they would be.
    const superAdmins = await activeSuperAdmins(client);
    if (dryRun) {
      await client.query("ROLLBACK");
      console.log("Dry run: nothing changed.");
      console.log(`Active super admins would be: ${superAdmins.join(", ") || "none"}`);
      return;
    }
    await client.query("COMMIT");
    console.log(`Done. Roles were ${storedRoles(before)}, now ${change.stored}.`);
    console.log(`Active super admins: ${superAdmins.join(", ") || "none"}`);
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
