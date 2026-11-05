import "server-only";

import { cache } from "react";
import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { notEarning } from "@/features/commissions/domain/broker-rates";
import {
  getBroker,
  getBrokerOfUser,
  type BrokerRecord,
} from "@/features/commissions/queries/brokers.reads";
import {
  findCustomerByEmail,
  getClientBroker,
  getCustomer,
  listWorkingBrokers,
} from "@/features/customers/queries/customers.reads";
import { homeToday, licenseExpiryDay } from "@/features/profiles/captain-license";
import { findOrCreateCustomer } from "@/features/customers/use-cases";
import { listTimeline } from "@/features/history/queries/events.reads";
import { owedNowByOwner } from "@/features/owner-payouts/queries/payouts.reads";
import { getBoardRows } from "@/features/trips/queries/trip-views.reads";
import { DEFAULT_TIMEZONE } from "@/features/trips/queries/trip-sql";
import { listTripIds } from "@/features/trips/queries/trips.reads";
import { isTeamLogin } from "@/features/users/user-roles.constants";
import { userService } from "@/features/users/user.service";
import type { AdminUserAccount } from "@/features/users/user.types";
import { isFollowableAddress, normalizeEmail } from "@/shared/domain/contact";
import { diffDays, localDate, startOfLocalDay } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { OPEN_STAGES } from "@/shared/domain/values";
import { staffActor } from "@/shared/lib/auth/actor";
import { hasAdminRole } from "@/shared/lib/auth/permissions";
import config from "@/shared/lib/config";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { initials } from "@/shared/lib/utils/people-display";
import {
  canonicalHref,
  monthOf,
  resolveCanonicalPerson,
  rolesOfPerson,
  toPersonListRow,
  yearOf,
  type TripEmailLag,
} from "./domain/people";
import type {
  AddPersonChoices,
  PaidBy,
  PeopleListItem,
  PeopleListVM,
  PersonBroker,
  PersonCaptain,
  PersonPageResult,
  PersonPageVM,
  PortalUse,
} from "./people.types";
import { newGuestSchema, peopleListSchema } from "./people.validation";
import {
  brokerCommissionTotals,
  brokerNumbers,
  crewNumbers,
  findPersonIds,
  getCaptainDetails,
  getCrewNotes,
  guestNumbers,
  listCrewWork,
  listCustomerLeads,
  listPeople,
  ownerNumbers,
  staffNumbers,
  type CaptainDetailsRow,
} from "./queries/people.reads";

/**
 * People (PORTALS 9.6): one directory of everyone KOS deals with, and one
 * page per person. Admins (the user, customer and owner permissions). A
 * person's page takes a customer, user or broker id and sends the others to
 * the one canonical id (PORTALS 3.4); owner records have their own page,
 * the owner face (owner-face.data.ts).
 */

/** How many trips and leads a person page lists. */
const LISTED = 50;
/** The captain and crew Work block looks this far ahead. */
const WORK_DAYS = 30;

const stripeCustomerHref = (id: string | null) =>
  id ? `https://dashboard.stripe.com${config.stripeLive ? "" : "/test"}/customers/${id}` : null;

/** Local midnight on a team-zone date. */
const teamDay = (d: string) => startOfLocalDay(d, DEFAULT_TIMEZONE);

function paidBy(n: { payoutMethod: "STRIPE" | "ZELLE" | null; stripeReady: boolean }): PaidBy {
  if (n.payoutMethod === "ZELLE") return "ZELLE";
  if (n.payoutMethod === "STRIPE" && n.stripeReady) return "DIRECT_DEPOSIT";
  return "NOT_SET";
}

function portalUse(n: { members: number; openInvites: number }): PortalUse {
  if (n.members > 0) return "USING";
  return n.openInvites > 0 ? "INVITED" : "NONE";
}

/** One page of the People list, with the numbers its pill shows. */
export async function listPeoplePage(raw: unknown): Promise<PeopleListVM> {
  const me = await assertCan({ user: ["list"], customer: ["view"], owner: ["view"] });
  const f = parseOrThrow(peopleListSchema, raw);
  const now = new Date();
  const { rows, total } = await listPeople(db, {
    text: f.text,
    pill: f.pill,
    only: f.only,
    page: f.page,
    pageSize: f.pageSize,
  });
  const items: PeopleListItem[] = rows.map(toPersonListRow);
  const ids = (pick: (r: PeopleListItem) => string | null) =>
    items.map(pick).filter((v): v is string => v !== null);
  const today = localDate(now, DEFAULT_TIMEZONE);

  if (f.pill === "guest") {
    const numbers = await guestNumbers(
      db,
      ids((r) => r.customerId),
      now
    );
    for (const r of items) {
      if (r.customerId)
        r.guest = numbers.get(r.customerId) ?? { trips: 0, bookedCents: 0, lastTripAt: null };
    }
  } else if (f.pill === "owner") {
    const numbers = await ownerNumbers(
      db,
      ids((r) => (r.kind === "owner" ? r.id : null)),
      now
    );
    // Owed now is money: only for who may see payouts.
    const owed = can(me, { payout: ["view"] })
      ? await owedNowByOwner(db, now)
      : new Map<string, number>();
    for (const r of items) {
      const n = numbers.get(r.id);
      if (!n) continue;
      r.ownerInfo = {
        boats: n.boats,
        paidBy: r.keptByKos ? "NOT_SET" : paidBy(n),
        // KOS fleet isn't paid out, so it never owes itself anything.
        owedNowCents: r.keptByKos ? 0 : (owed.get(r.id) ?? 0),
        portal: portalUse(n),
        people: n.people,
      };
    }
  } else if (f.pill === "crew") {
    const month = monthOf(today);
    const numbers = await crewNumbers(
      db,
      ids((r) => r.userId),
      {
        now,
        monthStart: teamDay(month.first),
        monthEnd: teamDay(month.next),
      }
    );
    for (const r of items) {
      const n = r.userId ? numbers.get(r.userId) : undefined;
      if (!n) continue;
      r.crewInfo = { captain: r.roles.includes("captain"), crew: r.roles.includes("crew"), ...n };
    }
  } else if (f.pill === "broker") {
    const numbers = await brokerNumbers(
      db,
      ids((r) => r.brokerId),
      teamDay(yearOf(today))
    );
    for (const r of items) {
      const n = r.brokerId ? numbers.get(r.brokerId) : undefined;
      if (!n) continue;
      r.brokerInfo = {
        isTeam: n.isTeam,
        commissionBps: n.defaultCommissionBps,
        notEarning: notEarning({
          isTeam: n.isTeam,
          userId: r.userId,
          loginIsAdmin: hasAdminRole(r.roles),
        }),
        owedCents: n.owedCents,
        paidThisYearCents: n.paidThisYearCents,
      };
    }
  } else if (f.pill === "staff") {
    const numbers = await staffNumbers(
      db,
      ids((r) => r.userId)
    );
    for (const r of items) {
      const n = r.userId ? numbers.get(r.userId) : undefined;
      if (n) r.staffInfo = n;
    }
  }

  return { pill: f.pill, rows: items, total, page: f.page, pageSize: f.pageSize, now };
}

/** A license running out within this many days reads amber. */
const LICENSE_SOON_DAYS = 60;

function captainVM(c: CaptainDetailsRow, now: Date): PersonCaptain {
  const expiry = c.licenseExpiry ? licenseExpiryDay(c.licenseExpiry) : null;
  const today = homeToday(now);
  return {
    status: c.status,
    licenseType: c.licenseType,
    licenseNumber: c.licenseNumber,
    licenseExpiry: expiry,
    license:
      expiry === null
        ? "missing"
        : expiry < today
          ? "expired"
          : diffDays(expiry, today) <= LICENSE_SOON_DAYS
            ? "soon"
            : "ok",
    uscg: c.uscg,
    maxPassengers: c.maxPassengers,
    defaultTripCostCents: c.defaultTripCostCents,
    notes: c.adminNotes,
  };
}

function brokerVM(
  b: BrokerRecord,
  totals: { owedCents: number; paidThisYearCents: number }
): PersonBroker {
  return {
    id: b.id,
    recordOnly: b.userId === null,
    name: b.name,
    email: b.email,
    phone: b.phone,
    isTeam: b.isTeam,
    commissionBps: b.defaultCommissionBps,
    zelleContact: b.zelleContact,
    isActive: b.isActive,
    notes: b.notes,
    owedCents: totals.owedCents,
    paidThisYearCents: totals.paidThisYearCents,
    createdAt: b.createdAt,
  };
}

/**
 * Where a guest's trip emails go while their customer email isn't their
 * login's (SCHEMA-REVIEW 4.5), however that happened, and until when: null
 * when they match. Their customer email follows a confirmed login email at
 * the next sign-in, unless another customer already has that address.
 */
async function tripEmailLagOf(
  customer: { email: string | null },
  login: Pick<AdminUserAccount, "email" | "emailVerified">
): Promise<TripEmailLag | null> {
  const loginEmail = normalizeEmail(login.email);
  if (!loginEmail || normalizeEmail(customer.email) === loginEmail) return null;
  if (!login.emailVerified) return { to: customer.email, until: "confirmed" };
  const holder = await findCustomerByEmail(db, loginEmail);
  return { to: customer.email, until: holder ? "sorted-out" : "signed-in" };
}

/**
 * The person page: one person, whichever of their ids the link used. A user
 * or broker id of someone with a customer, and an owner record's id, come
 * back as a redirect to the canonical page.
 */
async function readPersonPage(rawId: string): Promise<PersonPageResult> {
  const me = await assertCan({ user: ["get"], customer: ["view"], trip: ["view-all"] });
  if (!isUuid(rawId)) throw new AccessDenied("That person doesn't exist.", 404);
  const person = resolveCanonicalPerson(rawId, await findPersonIds(db, rawId));
  if (!person) throw new AccessDenied("That person doesn't exist.", 404);
  // Owner records always redirect: they live on the owner face.
  if (person.redirect) return { redirect: canonicalHref(person) };

  const now = new Date();
  const today = localDate(now, DEFAULT_TIMEZONE);
  const scope = { userId: me.id, viewAll: true };

  // Who they are: the customer, the login, the broker record.
  const customer = person.kind === "customer" ? await getCustomer(db, person.id) : null;
  const userId = person.kind === "user" ? person.id : (customer?.userId ?? null);
  const account = userId ? await userService.getAdminAccount(userId) : null;
  const brokerRow =
    person.kind === "broker"
      ? await getBroker(db, person.id)
      : userId
        ? await getBrokerOfUser(db, userId)
        : null;
  if (!customer && !account && !brokerRow)
    throw new AccessDenied("That person doesn't exist.", 404);

  // Their trips and leads as the guest.
  const policy = await getPolicy(db);
  const theirs = customer
    ? await listTripIds(
        db,
        { customerId: customer.id, sort: "created", page: 1, pageSize: LISTED },
        scope
      )
    : { ids: [], total: 0 };
  const trips = theirs.ids.length > 0 ? await getBoardRows(db, theirs.ids, now, policy) : [];
  const allLeads = customer ? await listCustomerLeads(db, customer.id, LISTED) : [];
  // A converted lead is its trip, listed already.
  const leads = allLeads.filter((l) => l.status !== "CONVERTED");

  const userRoles = account?.roles ?? [];
  const roles = rolesOfPerson({
    userRoles,
    brokerRecordOnly: person.kind === "broker",
    ownerMember: (account?.owners ?? []).some((o) => !o.isHouse),
    hasCustomer: customer !== null,
    dealings: theirs.total > 0 || allLeads.length > 0,
  });

  // Staff: the open trips assigned to them, less their own (listed in Trips).
  const isStaff = userRoles.includes("admin") || userRoles.includes("broker");
  const assignedIds = isStaff
    ? await listTripIds(
        db,
        { staff: userId!, stages: [...OPEN_STAGES], sort: "start", page: 1, pageSize: LISTED },
        scope
      )
    : null;
  const ownTrips = new Set(theirs.ids);
  const othersIds = assignedIds?.ids.filter((tripId) => !ownTrips.has(tripId)) ?? [];
  const assigned = assignedIds
    ? {
        rows: othersIds.length > 0 ? await getBoardRows(db, othersIds, now, policy) : [],
        total: assignedIds.total,
      }
    : null;

  // Captains and crew: the next 30 days, the captain's details and the crew's notes.
  const onCrew = userRoles.includes("captain") || userRoles.includes("crew");
  const crewWork =
    onCrew && userId
      ? {
          trips: (
            await listCrewWork(db, userId, now, new Date(now.getTime() + WORK_DAYS * 86_400_000))
          ).map((w) => ({
            tripId: w.tripId,
            tripRef: formatTripRef(w.tripNumber),
            stage: w.stage,
            boatName: w.boatName,
            startsAt: w.startsAt,
            endsAt: w.endsAt,
            timezone: w.timezone,
            as: w.as,
          })),
        }
      : null;
  const captainRow =
    userId && userRoles.includes("captain") ? await getCaptainDetails(db, userId) : null;
  const crewRow = userId && userRoles.includes("crew") ? await getCrewNotes(db, userId) : null;

  // Whose client a guest is: their broker's record, and whether new work goes to them now.
  const clientOf = customer?.brokerId ? await getBroker(db, customer.brokerId) : null;
  const working = customer && clientOf ? (await getClientBroker(db, customer.id)) !== null : false;
  const moveClient = customer !== null && can(me, { commission: ["manage"] });
  // A broker can't be their own client: their own record isn't offered.
  const brokerChoices = moveClient
    ? (await listWorkingBrokers(db))
        .filter((b) => b.userId !== customer.userId)
        .map((b) => ({ id: b.brokerId, name: b.name }))
    : [];

  // A former broker's record (the role was taken away) keeps its commissions, but not the block.
  const broker =
    brokerRow && roles.includes("broker")
      ? brokerVM(brokerRow, await brokerCommissionTotals(db, brokerRow.id, teamDay(yearOf(today))))
      : null;

  // Their guest record's timeline, a broker's edits (rate, team, contact) and their login's
  // access (roles, deactivation).
  const customerTimeline = customer ? await listTimeline(db, { customerId: customer.id }) : [];
  const brokerTimeline = brokerRow ? await listTimeline(db, { brokerId: brokerRow.id }) : [];
  const loginTimeline = userId ? await listTimeline(db, { subjectUserId: userId }) : [];
  const timeline = [...customerTimeline, ...brokerTimeline, ...loginTimeline].sort(
    (a, b) => b.at.getTime() - a.at.getTime()
  );

  // A guest's email follows their login's when it's a real address (relay and stand-in ones aren't).
  const loginAddress = normalizeEmail(account?.email);
  const emailFollowsLogin =
    customer !== null && loginAddress !== null && isFollowableAddress(loginAddress);
  const tripEmailLag =
    customer && account && emailFollowsLogin ? await tripEmailLagOf(customer, account) : null;

  // Someone else's staff or broker login is a super admin's to change (user.data.ts).
  const teamLoginLocked =
    account !== null &&
    userId !== me.id &&
    isTeamLogin(account.roles) &&
    !can(me, { team: ["manage"] });

  const name =
    customer?.name.trim() ||
    account?.name.trim() ||
    [account?.firstName, account?.lastName].filter(Boolean).join(" ") ||
    brokerRow?.name ||
    account?.email ||
    "No name";
  const page: PersonPageVM = {
    id: person.id,
    kind: person.kind,
    name,
    firstName: account?.firstName?.trim() || name.split(/\s+/)[0],
    initials: initials(name),
    image: account?.profileImage ?? null,
    roles,
    deactivated: account?.deactivated ?? (brokerRow ? !brokerRow.isActive : false),
    email: customer?.email ?? account?.email ?? brokerRow?.email ?? null,
    phone: customer?.phone ?? account?.phoneNumber ?? brokerRow?.phone ?? null,
    hasLogin: account !== null,
    customer: customer
      ? {
          id: customer.id,
          name: customer.name,
          email: customer.email,
          phone: customer.phone,
          relayEmail: customer.relayEmail,
          company: customer.company,
          socialHandle: customer.socialHandle,
          notes: customer.notes,
          source: customer.source,
          stripeCustomerId: customer.stripeCustomerId,
          marketingConsentAt: customer.marketingConsentAt,
          marketingConsentSource: customer.marketingConsentSource,
          marketingUnsubscribedAt: customer.marketingUnsubscribedAt,
          smsConsentAt: customer.smsConsentAt,
          smsConsentSource: customer.smsConsentSource,
          smsOptedOutAt: customer.smsOptedOutAt,
          createdAt: customer.createdAt,
          broker: clientOf && { id: clientOf.id, name: clientOf.name, working },
        }
      : null,
    emailFollowsLogin,
    tripEmailLag,
    account,
    broker,
    trips,
    tripsTotal: theirs.total,
    leads,
    assigned,
    crewWork,
    captain: captainRow ? captainVM(captainRow, now) : null,
    crew: crewRow ? { notes: crewRow.adminNotes } : null,
    owners: account?.owners ?? [],
    timeline,
    stripeHref: stripeCustomerHref(customer?.stripeCustomerId ?? account?.stripeCustomerId ?? null),
    brokerChoices,
    can: {
      editCustomer: can(me, { customer: ["edit"] }),
      moveClient,
      editLogin: can(me, { user: ["update"] }) && !teamLoginLocked,
      editCaptain: can(me, { user: ["update"] }),
      setRoles: can(me, { team: ["manage"] }),
      editCommission: can(me, { commission: ["manage"] }),
      isSelf: userId === me.id,
    },
  };
  return { page };
}

/** One read per request: the page and its tab title share it. */
export const getPersonPage = cache(readPersonPage);

/** What Add person offers the viewer: the team's (a broker adds a client with a trip or lead). */
export async function getAddPersonChoices(): Promise<AddPersonChoices> {
  const me = await assertCan({ customer: ["edit", "view-all"] });
  return { staff: can(me, { team: ["manage"] }), broker: can(me, { commission: ["manage"] }) };
}

/** Add person, guest: finds them by email or phone first, so nobody is added twice. */
export async function addGuest(raw: unknown): Promise<{ customerId: string; created: boolean }> {
  const me = await assertCan({ customer: ["edit", "view-all"] });
  const input = parseOrThrow(newGuestSchema, raw);
  return runUseCase(
    findOrCreateCustomer,
    { name: input.name, email: input.email || null, phone: input.phone || null, source: "staff" },
    staffActor(me)
  );
}
