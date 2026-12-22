import { and, desc, eq, getTableName, inArray, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Queryable } from "@/database/client";
import { accounts, events, inquiries, trips, users } from "@/database/schema";
import { loginProvidersSql } from "@/features/auth/queries/login-marks.reads";
import { onOwnerTeamSql } from "@/features/users/queries/login-history.reads";
import type { LoginMarks } from "@/features/users/sign-in-state";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { OPEN_STAGES } from "@/shared/domain/values";
import { parseRoles, PORTAL_ROLES, type Role } from "@/shared/lib/auth/permissions";
import { holdsAnyRoleSql } from "@/shared/lib/auth/role-sql";
import type { TeamRoleChange } from "../domain/team";

/**
 * Settings > Workspace members' reads (team.data.ts): the staff logins, the
 * work assigned to them, and when each joined the workspace. Whether a login has
 * signed in is read from the same marks the password emails read
 * (login-marks.reads.ts, sign-in-state.ts).
 */

/** A login as the team doors and the Workspace members page read it. */
export interface TeamLoginRow extends LoginMarks {
  id: string;
  firstName: string | null;
  lastName: string | null;
  /** Its name, else first and last, else the email. */
  name: string;
  email: string;
  phone: string | null;
  roles: Role[];
  deactivated: boolean;
  createdAt: Date;
  /** It has a guest record (customer.user_id). */
  hasGuestRecord: boolean;
  /** On the team of an owner that isn't KOS fleet (onOwnerTeamSql). */
  onOwnerTeam: boolean;
}

/** The user table's id, written with its table's name: the select below joins account. */
const userIdSql = sql`${sql.identifier(getTableName(users))}.${sql.identifier("id")}`;

async function loginsWhere(q: Queryable, where: SQL | undefined): Promise<TeamLoginRow[]> {
  const rows = await q
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      name: users.name,
      email: users.email,
      phone: users.phoneNumber,
      role: users.role,
      banned: users.banned,
      createdAt: users.createdAt,
      emailVerified: users.emailVerified,
      phoneVerified: users.phoneVerified,
      firstSignedInAt: users.firstSignedInAt,
      providers: loginProvidersSql,
      hasGuestRecord: sql<boolean>`EXISTS (SELECT 1 FROM customer c WHERE c.user_id = ${userIdSql})`,
      onOwnerTeam: onOwnerTeamSql(users.id),
    })
    .from(users)
    .leftJoin(accounts, eq(accounts.userId, users.id))
    .where(where)
    .groupBy(users.id);
  return rows.map((r) => ({
    id: r.id,
    firstName: r.firstName,
    lastName: r.lastName,
    name:
      r.name.trim() ||
      [r.firstName, r.lastName].filter((part) => part?.trim()).join(" ") ||
      r.email,
    email: r.email,
    phone: r.phone,
    roles: parseRoles(r.role),
    deactivated: Boolean(r.banned),
    createdAt: r.createdAt,
    providers: r.providers,
    emailVerified: r.emailVerified,
    phoneVerified: r.phoneVerified,
    firstSignedInAt: r.firstSignedInAt,
    hasGuestRecord: r.hasGuestRecord === true,
    onOwnerTeam: r.onOwnerTeam === true,
  }));
}

/**
 * Every login whose roles open the admin portal (PORTAL_ROLES: super
 * admins, admins, Operations, Finance, Marketing), deactivated ones too.
 * In no order: the page sorts them (sortTeam).
 */
export async function listStaffLogins(q: Queryable): Promise<TeamLoginRow[]> {
  return loginsWhere(q, holdsAnyRoleSql(users.role, PORTAL_ROLES));
}

/** One login, on the team or not, by id or by email (any case); null when there's none. */
export async function findTeamLogin(
  q: Queryable,
  by: { id: string } | { email: string }
): Promise<TeamLoginRow | null> {
  const where =
    "id" in by
      ? eq(users.id, by.id)
      : sql`lower(${users.email}) = ${by.email.trim().toLowerCase()}`;
  const [row] = await loginsWhere(q, where);
  return row ?? null;
}

export interface StaffNumbers {
  openLeads: number;
  openTrips: number;
}

/** The open leads and trips assigned to each of them. */
export async function staffNumbers(
  q: Queryable,
  userIds: string[]
): Promise<Map<string, StaffNumbers>> {
  const out = new Map<string, StaffNumbers>();
  if (userIds.length === 0) return out;
  const tripCounts = await q
    .select({ id: trips.staffUserId, n: sql<number>`count(*)`.mapWith(Number) })
    .from(trips)
    .where(
      and(
        inArray(trips.staffUserId, userIds),
        inArray(trips.stage, [...OPEN_STAGES]),
        eq(trips.hiddenUntilPaid, false)
      )
    )
    .groupBy(trips.staffUserId);
  const leadCounts = await q
    .select({ id: inquiries.staffUserId, n: sql<number>`count(*)`.mapWith(Number) })
    .from(inquiries)
    .where(
      and(inArray(inquiries.staffUserId, userIds), inArray(inquiries.status, ["NEW", "REPLIED"]))
    )
    .groupBy(inquiries.staffUserId);
  const tripsBy = new Map(tripCounts.map((r) => [r.id, r.n]));
  const leadsBy = new Map(leadCounts.map((r) => [r.id, r.n]));
  for (const id of userIds) {
    out.set(id, { openTrips: tripsBy.get(id) ?? 0, openLeads: leadsBy.get(id) ?? 0 });
  }
  return out;
}

/**
 * Their logged role changes (user.roles_changed), newest first, with who
 * made each by name: joinedTeam picks the one that put them on the team.
 */
export async function teamRoleChanges(q: Queryable, userIds: string[]): Promise<TeamRoleChange[]> {
  if (userIds.length === 0) return [];
  const actor = alias(users, "actor");
  const rows = await q
    .select({
      userId: events.subjectUserId,
      at: events.createdAt,
      before: events.before,
      after: events.after,
      by: sql<string | null>`coalesce(nullif(btrim(${actor.name}), ''),
        nullif(btrim(concat_ws(' ', ${actor.firstName}, ${actor.lastName})), ''), ${actor.email})`,
    })
    .from(events)
    .leftJoin(actor, eq(actor.id, events.actorUserId))
    .where(and(eq(events.type, EVENT_TYPES.ROLES_CHANGED), inArray(events.subjectUserId, userIds)))
    .orderBy(desc(events.createdAt));
  return rows.flatMap((r) =>
    r.userId ? [{ userId: r.userId, at: r.at, by: r.by, before: r.before, after: r.after }] : []
  );
}
