import "server-only";

import { ilike, or } from "drizzle-orm";

import { db } from "@/database/client";
import { boats, users } from "@/database/schema";
import { makeOrModelLike } from "@/features/boat-catalog/boat-catalog.service";

/**
 * The command bar's people and boats (the kept CRUD tables). Server-only and
 * not access-checked: admin-search.data.ts checks the admin, and finds trips,
 * inquiries and customers through their own reads.
 */
export async function searchPeopleAndBoats(query: string, limit = 5) {
  const term = `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const people = await db
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      username: users.username,
    })
    .from(users)
    .where(
      or(
        ilike(users.firstName, term),
        ilike(users.lastName, term),
        ilike(users.email, term),
        ilike(users.username, term)
      )
    )
    .limit(limit);
  const fleet = await db
    .select({ id: boats.id, name: boats.name, locationLabel: boats.locationLabel })
    .from(boats)
    .where(or(ilike(boats.name, term), makeOrModelLike(term), ilike(boats.locationLabel, term)))
    .limit(limit);
  return { people, fleet };
}
