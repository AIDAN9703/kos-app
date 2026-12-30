import "server-only";

import { db } from "@/database/client";
import {
  mergePeople,
  parseTripNumber,
  rankHits,
  searchAmountCents,
  tripAmountMatch,
  type TripAmountMatch,
} from "@/features/admin/admin-search.rank";
import type { AdminSearchHit } from "@/features/admin/admin-search.types";
import { searchScopesFor } from "@/features/admin/search-access";
import {
  paymentsOfAmount,
  searchBoats,
  searchOwners,
  searchPeople,
  tripsOfAmount,
  type PersonSearchRow,
} from "@/features/admin/queries/admin-search.reads";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { listInquiries } from "@/features/inquiries/queries/inquiries.reads";
import { getBoardRows } from "@/features/trips/queries/trip-views.reads";
import { listTripIds } from "@/features/trips/queries/trips.reads";
import { STAGE_LABELS } from "@/features/trips/trip-presentation";
import type { BoardRow } from "@/features/trips/board.types";
import { parseTripRef } from "@/shared/domain/trip-ref";
import type { LocalDate } from "@/shared/domain/local-time";
import type { InquiryStatus } from "@/shared/domain/values";
import { parseRoles, type Role } from "@/shared/lib/auth/permissions";
import { formatCents } from "@/shared/money";
import { AccessDenied } from "@/shared/lib/errors";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { dayWords } from "@/shared/domain/when-words";

/**
 * The admin command bar's search (PORTALS 3.3): trips by number, guest, boat
 * or amount (to match a Zelle deposit), leads, people (one hit per person),
 * owners and boats. Staff in the admin portal, each kind only for a role
 * that may read it and open its page (SEARCH_SCOPE_ACCESS): admins and
 * super admins find all of them; Marketing none, so their bar goes to pages
 * only. The hits come back ranked (admin-search.rank.ts), someone who is only
 * on the mailing list last, and marked.
 */

const PER_KIND = 5;
const MAX_QUERY = 200;

const LEAD_STATUS: Record<InquiryStatus, string> = {
  NEW: "New",
  REPLIED: "Replied",
  CONVERTED: "Became a trip",
  CLOSED: "Closed",
};

/** The PORTALS 2.2 role words, for the roles a login carries. A guest is anyone else. */
const ROLE_WORDS: Partial<Record<Role, string>> = {
  superadmin: "Super admin",
  admin: "Admin",
  ops: "Operations",
  finance: "Finance",
  marketing: "Marketing",
  broker: "Broker",
  captain: "Captain",
  crew: "Crew",
};

/** How an amount matched a trip: by its own figures, or by one of its payments. */
type AmountMatch = TripAmountMatch | "paid" | "paymentClearing";

const AMOUNT_WORDS: Record<AmountMatch, string> = {
  balance: "Balance",
  // A bank payment on its way covers it: the trip isn't waiting for this money.
  clearing: "Balance clearing",
  deposit: "Deposit",
  total: "Total",
  paid: "Paid",
  // A bank payment of this amount that hasn't landed: not paid yet.
  paymentClearing: "Payment clearing",
};

const join = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");

function leadDay(date: LocalDate | null): string | null {
  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * The trips an amount belongs to: what each trip owes now, its deposit
 * before anything is paid, or its total, as trip_figures keeps them; then
 * payments of that amount. At most PER_KIND, the most recently changed trip
 * first, however old.
 */
async function tripsByAmount(cents: number): Promise<Map<string, AmountMatch>> {
  const found = new Map<string, AmountMatch>();
  for (const trip of await tripsOfAmount(db, cents)) {
    const which = tripAmountMatch(trip, cents);
    if (which) found.set(trip.tripId, which);
    if (found.size >= PER_KIND) return found;
  }
  for (const payment of await paymentsOfAmount(db, cents, PER_KIND)) {
    if (!found.has(payment.tripId)) {
      found.set(payment.tripId, payment.state === "PROCESSING" ? "paymentClearing" : "paid");
    }
    if (found.size >= PER_KIND) break;
  }
  return found;
}

function tripHit(
  row: BoardRow,
  now: Date,
  tripNumber: number | null,
  amount: { cents: number; which: AmountMatch } | null,
  base = "/admin/trips"
): AdminSearchHit {
  const first = row.boats[0];
  const isNumber = tripNumber !== null && parseTripRef(row.tripRef) === tripNumber;
  return {
    kind: "trip",
    id: row.tripId,
    title: `${row.tripRef} · ${row.customerName}`,
    subtitle: join([
      amount && !isNumber ? `${AMOUNT_WORDS[amount.which]} ${formatCents(amount.cents)}` : null,
      first?.name,
      first ? dayWords(first.startsAt, row.timezone, now) : null,
      STAGE_LABELS[row.stage],
    ]),
    url: `${base}/${row.tripId}`,
    match: isNumber ? "number" : amount ? "amount" : "text",
  };
}

type LeadRow = Awaited<ReturnType<typeof listInquiries>>["rows"][number];

function leadHit(lead: LeadRow, base = "/admin/trips"): AdminSearchHit {
  return {
    kind: "lead",
    id: lead.id,
    title: lead.customerName,
    subtitle: join(["Lead", lead.boatName, leadDay(lead.preferredDate), LEAD_STATUS[lead.status]]),
    url: `${base}/leads/${lead.id}`,
    match: "text",
  };
}

function personRoles(p: PersonSearchRow): string | null {
  const roles = p.roles ? parseRoles(p.roles) : [];
  // A super admin is an admin too: said once.
  const shown = roles.includes("superadmin") ? roles.filter((r) => r !== "admin") : roles;
  const words = shown.flatMap((r) => (ROLE_WORDS[r] ? [ROLE_WORDS[r]] : []));
  if (p.brokerId && !words.includes("Broker")) words.push("Broker");
  return words.length > 0 ? words.join(", ") : null;
}

export async function searchAdmin(rawQuery: string): Promise<AdminSearchHit[]> {
  const admin = await assertCan({ portal: ["admin"] });
  // Each kind on its own: what this role may read, never five permissions at once.
  const finds = new Set(searchScopesFor((request) => can(admin, request)));
  const query = String(rawQuery ?? "")
    .trim()
    .slice(0, MAX_QUERY);
  if (query.length < 2 || finds.size === 0) return [];
  const scope = { userId: admin.id, viewAll: true };
  const now = new Date();
  const tripNumber = parseTripNumber(query);

  // One read at a time: they share the pool with the page.
  let tripRows: BoardRow[] = [];
  let byAmount = new Map<string, AmountMatch>();
  let amountCents: number | null = null;
  if (finds.has("trips")) {
    const policy = await getPolicy(db);
    const { ids: textIds } = await listTripIds(
      db,
      { text: query, sort: "updated", page: 1, pageSize: PER_KIND },
      scope
    );
    const textRows = textIds.length > 0 ? await getBoardRows(db, textIds, now, policy) : [];
    // Bare digits that are a trip's number find that trip, not a money scan (searchAmountCents).
    const numberFound =
      tripNumber !== null && textRows.some((row) => parseTripRef(row.tripRef) === tripNumber);
    amountCents = searchAmountCents(query, numberFound);
    if (amountCents !== null) byAmount = await tripsByAmount(amountCents);
    const amountIds = [...byAmount.keys()].filter((id) => !textIds.includes(id));
    tripRows = [
      ...textRows,
      ...(amountIds.length > 0 ? await getBoardRows(db, amountIds, now, policy) : []),
    ];
  }
  const leads = finds.has("leads")
    ? (await listInquiries(db, { text: query, page: 1, pageSize: PER_KIND }, scope, now)).rows
    : [];
  const people =
    finds.has("guests") || finds.has("people")
      ? mergePeople(
          await searchPeople(db, query, PER_KIND, {
            guests: finds.has("guests"),
            logins: finds.has("people"),
          })
        )
      : [];
  const owners = finds.has("owners") ? await searchOwners(db, query, PER_KIND) : [];
  const fleet = finds.has("boats") ? await searchBoats(db, query, PER_KIND) : [];

  const hits: AdminSearchHit[] = [
    ...tripRows.map((row) => {
      const which = byAmount.get(row.tripId);
      return tripHit(
        row,
        now,
        tripNumber,
        which && amountCents !== null ? { cents: amountCents, which } : null
      );
    }),
    ...leads.map((lead) => leadHit(lead)),
    ...people.map((person) => ({
      kind: "person" as const,
      id: person.personId,
      title: person.name,
      subtitle:
        join([
          person.email ?? person.phone,
          personRoles(person),
          person.listOnly && "Mailing list",
        ]) || undefined,
      url: `/admin/directory/${person.personId}`,
      match: "text" as const,
      listOnly: person.listOnly,
    })),
    ...owners.map((owner) => ({
      kind: "owner" as const,
      id: owner.id,
      title: owner.isHouse ? "KOS fleet" : owner.name,
      subtitle: join([
        owner.isHouse ? "KOS's own boats" : "Owner",
        `${owner.boatCount} boat${owner.boatCount === 1 ? "" : "s"}`,
        owner.contactEmail,
      ]),
      url: `/admin/directory/owners/${owner.id}`,
      match: "text" as const,
    })),
    ...fleet.map((boat) => ({
      kind: "boat" as const,
      id: boat.id,
      title: boat.name,
      subtitle:
        join([
          boat.ownerIsHouse ? "KOS fleet" : boat.ownerName,
          boat.locationLabel,
          !boat.active && "Hidden",
        ]) || undefined,
      url: `/admin/boats/${boat.id}`,
      match: "text" as const,
    })),
  ];
  return rankHits(query, hits, PER_KIND);
}

/**
 * The broker portal's search (PORTALS 5.1, 3.3): their own trips (by
 * number, guest or boat) and leads, the same scope as their Trips list,
 * opening under /brokers. No people, owners, boats or amounts: those reach
 * the company's records.
 */
export async function searchBroker(rawQuery: string): Promise<AdminSearchHit[]> {
  const user = await assertCan({ trip: ["view"], inquiry: ["view"] });
  if (!user.isStaff && !user.isBroker) throw new AccessDenied();
  const query = String(rawQuery ?? "")
    .trim()
    .slice(0, MAX_QUERY);
  if (query.length < 2) return [];
  const scope = { userId: user.id, viewAll: false };
  const now = new Date();
  const tripNumber = parseTripNumber(query);

  const policy = await getPolicy(db);
  const { ids } = await listTripIds(
    db,
    { text: query, sort: "updated", page: 1, pageSize: PER_KIND },
    scope
  );
  const tripRows = ids.length > 0 ? await getBoardRows(db, ids, now, policy) : [];
  const leads = await listInquiries(db, { text: query, page: 1, pageSize: PER_KIND }, scope, now);
  return rankHits(
    query,
    [
      ...tripRows.map((row) => tripHit(row, now, tripNumber, null, "/brokers/trips")),
      ...leads.rows.map((lead) => leadHit(lead, "/brokers/trips")),
    ],
    PER_KIND
  );
}
