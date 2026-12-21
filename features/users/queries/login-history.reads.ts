import { eq, getTableName, sql, type AnyColumn, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { users } from "@/database/schema";
import { EVENT_TYPES } from "@/shared/domain/event-types";

/**
 * What a login has done or has had done to it, for deleting it (user.service.ts
 * hasNoRecords, the delete use cases, and the copy of this SQL in
 * database/scripts/clear-trial-test-data.ts, which must stay the same).
 */

/** The types that only record a login's own access or details. */
const OWN_ACCESS_TYPES = [
  EVENT_TYPES.ROLES_CHANGED,
  EVENT_TYPES.USER_DEACTIVATED,
  EVENT_TYPES.USER_REACTIVATED,
  EVENT_TYPES.LOGIN_DETAILS_CHANGED,
];

/**
 * True when nothing points at this login, so deleting it loses no history:
 * no trips or inquiries as a customer, none worked by them, no boat they
 * captained or crewed, no payment they recorded, no commission or client on
 * their broker record, no event they did or that's about them. False when
 * there's no such login. (Owner memberships go with
 * them; the owner and its boats stay. The delete doors refuse a member of an
 * owner's team themselves: onOwnerTeam.) Events about them matter because
 * event.subject_user_id cascades: deleting the login would take rows like
 * "Captain: X" off a trip's timeline (SCHEMA-REVIEW 4.7), and the customer
 * link a verified email makes, so those block.
 *
 * These events don't, because they go with the login and nobody else's
 * history shows them:
 * - a change to the login's own access or details on nothing but the login
 *   (user.roles_changed, user.deactivated, user.reactivated or
 *   user.details_changed with no trip, inquiry, customer, owner or boat on the
 *   row), so a login made by mistake through Add person (which logs the roles
 *   it was given) can still be deleted, deactivated first or not;
 * - an edit to the login's own broker record (broker.changed, its rate or
 *   contact), which by the rule above has no commission and no client, so a
 *   broker added by mistake can go, their empty record with them;
 * - with `apartFromCustomer`, the rows of that guest record that name no
 *   trip, trip boat, lead, owner or boat: the record is deleted with the
 *   login, and its events cascade with it.
 */
export async function loginHasNoRecords(
  q: Queryable,
  userId: string,
  opts: { apartFromCustomer?: string | null } = {}
): Promise<boolean> {
  const apart = opts.apartFromCustomer ?? null;
  // Its own guest record's rows, when that record goes too.
  const ownGuestRow = apart
    ? sql`(e.customer_id = ${apart} AND num_nonnulls(e.trip_id, e.trip_boat_id, e.inquiry_id, e.owner_account_id, e.boat_id) = 0)`
    : sql`false`;
  const [row] = await q
    .select({
      used: sql<boolean>`(
        EXISTS (SELECT 1 FROM customer c JOIN trip t ON t.customer_id = c.id WHERE c.user_id = ${userId})
        OR EXISTS (SELECT 1 FROM customer c JOIN inquiry i ON i.customer_id = c.id WHERE c.user_id = ${userId})
        OR EXISTS (SELECT 1 FROM trip WHERE staff_user_id = ${userId})
        OR EXISTS (SELECT 1 FROM inquiry WHERE staff_user_id = ${userId})
        OR EXISTS (SELECT 1 FROM trip_boat WHERE captain_user_id = ${userId})
        OR EXISTS (SELECT 1 FROM trip_boat_crew WHERE user_id = ${userId})
        OR EXISTS (SELECT 1 FROM payment WHERE recorded_by_user_id = ${userId})
        OR EXISTS (SELECT 1 FROM broker b JOIN commission m ON m.broker_id = b.id WHERE b.user_id = ${userId})
        OR EXISTS (SELECT 1 FROM broker b JOIN customer k ON k.broker_id = b.id WHERE b.user_id = ${userId})
        OR EXISTS (
          SELECT 1 FROM event e
          WHERE (e.actor_user_id = ${userId} AND NOT ${ownGuestRow})
            OR (
              e.subject_user_id = ${userId}
              AND NOT (
                (
                  e.type IN (${sql.join(
                    OWN_ACCESS_TYPES.map((t) => sql`${t}`),
                    sql`, `
                  )})
                  AND num_nonnulls(e.trip_id, e.trip_boat_id, e.inquiry_id, e.customer_id, e.owner_account_id, e.boat_id) = 0
                )
                OR (
                  e.type = ${EVENT_TYPES.BROKER_CHANGED}
                  AND num_nonnulls(e.trip_id, e.trip_boat_id, e.inquiry_id, e.customer_id, e.owner_account_id, e.boat_id) = 0
                  AND e.data->>'brokerId' IN (SELECT b.id::text FROM broker b WHERE b.user_id = ${userId})
                )
                OR ${ownGuestRow}
              )
            )
        )
      )`,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row ? !row.used : false;
}

/**
 * The login (an id, or a column holding one) is on the team of an owner
 * that isn't KOS's own (KOS fleet): the one rule the delete doors, the
 * person page and guestHistory read (onOwnerTeam, customers.reads.ts).
 *
 * A column is written with its table's name: in a select from one table
 * Drizzle writes columns bare, and a bare "id" inside this subquery is
 * ambiguous (om.id, oa.id), while a bare "user_id" would quietly read
 * om.user_id instead of the outer row's.
 */
export function onOwnerTeamSql(userId: AnyColumn | string): SQL<boolean> {
  const login =
    typeof userId === "string"
      ? sql`${userId}`
      : sql`${sql.identifier(getTableName(userId.table))}.${sql.identifier(userId.name)}`;
  return sql<boolean>`EXISTS (
    SELECT 1 FROM owner_account_member om JOIN owner_account oa ON oa.id = om.owner_account_id
    WHERE om.user_id = ${login} AND NOT oa.is_house
  )`;
}

/** The login is on the team of an owner that isn't KOS's own (onOwnerTeamSql). */
export async function onOwnerTeam(q: Queryable, userId: string): Promise<boolean> {
  const [row] = await q
    .select({ yes: onOwnerTeamSql(userId) })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.yes === true;
}

/** A login's name for the delete's log line ("No name" for one with none), or null when there's no such login. */
export async function loginName(q: Queryable, userId: string): Promise<string | null> {
  const [row] = await q
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row ? row.name.trim() || "No name" : null;
}
