import "server-only";

import { db } from "@/database/client";
import { searchPeopleAndBoats } from "@/features/admin/admin-search.service";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { searchCustomers } from "@/features/customers/queries/customers.reads";
import { listInquiries } from "@/features/inquiries/queries/inquiries.reads";
import { STAGE_LABELS } from "@/features/trips/trip-presentation";
import { getBoardRows } from "@/features/trips/queries/trip-views.reads";
import { listTripIds } from "@/features/trips/queries/trips.reads";
import { assertCan } from "@/shared/lib/utils/auth-utils";

/**
 * The admin command bar's search: trips (by reference, guest or boat),
 * inquiries, customers, people and boats. It needs the user list, the fleet
 * and every trip and inquiry (admins).
 */

export interface AdminSearchResult {
  id: string;
  title: string;
  subtitle?: string;
  type: "trip" | "inquiry" | "customer" | "user" | "boat";
  url: string;
}

const PER_KIND = 5;
const MAX_QUERY = 200;

export async function searchAdmin(rawQuery: string): Promise<AdminSearchResult[]> {
  const admin = await assertCan({ user: ["list"], boat: ["edit"], trip: ["view-all"], inquiry: ["view-all"] });
  const query = String(rawQuery ?? "").trim().slice(0, MAX_QUERY);
  if (query.length < 2) return [];
  const scope = { userId: admin.id, viewAll: true };
  const now = new Date();

  // One read at a time: they share the pool with the page.
  const { ids } = await listTripIds(db, { text: query, sort: "updated", page: 1, pageSize: PER_KIND }, scope);
  const tripRows = ids.length > 0 ? await getBoardRows(db, ids, now, await getPolicy(db)) : [];
  const inquiries = await listInquiries(db, { text: query, page: 1, pageSize: PER_KIND }, scope, now);
  const customers = await searchCustomers(db, query, PER_KIND);
  const { people, fleet } = await searchPeopleAndBoats(query, PER_KIND);

  return [
    ...tripRows.map((t) => ({
      id: t.tripId,
      title: `${t.tripRef} · ${t.customerName}`,
      subtitle: [t.boats[0]?.name, STAGE_LABELS[t.stage]].filter(Boolean).join(" · "),
      type: "trip" as const,
      url: `/admin/trips/${t.tripId}`,
    })),
    ...inquiries.rows.map((i) => ({
      id: i.id,
      title: i.customerName,
      subtitle: ["Inquiry", i.boatName, i.preferredDate].filter(Boolean).join(" · "),
      type: "inquiry" as const,
      url: `/admin/inquiries/${i.id}`,
    })),
    ...customers.map((c) => ({
      id: c.id,
      title: c.name,
      subtitle: c.email ?? c.phone ?? "Customer",
      type: "customer" as const,
      url: `/admin/customers/${c.id}`,
    })),
    ...people.map((user) => ({
      id: user.id,
      title: `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || user.username || user.email,
      subtitle: user.email ?? undefined,
      type: "user" as const,
      url: `/admin/users/${user.id}`,
    })),
    ...fleet.map((boat) => ({
      id: boat.id,
      title: boat.name,
      subtitle: boat.locationLabel ?? undefined,
      type: "boat" as const,
      url: `/admin/boats/${boat.id}`,
    })),
  ];
}
