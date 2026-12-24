import "server-only";

import { cache } from "react";
import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { notEarning } from "@/features/commissions/domain/broker-rates";
import { loadBrokerPanel } from "@/features/commissions/queries/broker-panel.reads";
import { loadBrokerTotals, owedOf } from "@/features/commissions/queries/commission-lines.reads";
import {
  brokerHistory,
  getBroker,
  getBrokerOfUser,
  type BrokerRecord,
} from "@/features/commissions/queries/brokers.reads";
import {
  guestDeleteBlock,
  liftableGuestBlock,
  ON_OWNER_TEAM,
} from "@/features/customers/domain/guest-delete";
import { isListOnly } from "@/features/customers/domain/list-only";
import {
  findCustomerByEmail,
  getClientBroker,
  getCustomer,
  guestHistory,
  listWorkingBrokers,
} from "@/features/customers/queries/customers.reads";
import { isListOnlyCustomer } from "@/features/customers/queries/list-only.reads";
import { staffConsentSource } from "@/features/marketing/domain/lists";
import { marketingStanding } from "@/features/marketing/queries/contacts.reads";
import { licenseExpiryDay } from "@/features/profiles/captain-license";
import type { Job } from "@/features/profiles/end-job.validation";
import { upcomingJobsFrom } from "@/features/profiles/upcoming-jobs";
import { findOrCreateCustomer, recordConsent } from "@/features/customers/use-cases";
import { timelineForViewer } from "@/features/history/domain/timeline-for-viewer";
import { listTimeline } from "@/features/history/queries/events.reads";
import { OWNER_MEMBERS } from "@/features/owner-accounts/domain/staff-access";
import { ownerBalances } from "@/features/owner-payouts/queries/payouts.reads";
import { flagsForViewer } from "@/features/trips/domain/attention";
import type { BoardRow } from "@/features/trips/board.types";
import { listUpcomingJobBoats } from "@/features/trips/queries/trip-boats.reads";
import { getBoardRows } from "@/features/trips/queries/trip-views.reads";
import { listTripIds } from "@/features/trips/queries/trips.reads";
import { onOwnerTeam } from "@/features/users/queries/login-history.reads";
import { crewJobsLockedFor, loginLockedFor } from "@/features/users/login-guard";
import { CREW_JOBS, isTeamLogin } from "@/features/users/user-roles.constants";
import { userService } from "@/features/users/user.service";
import type { AdminUserAccount } from "@/features/users/user.types";
import { isFollowableAddress, normalizeEmail } from "@/shared/domain/contact";
import {
  DEFAULT_TIMEZONE,
  diffDays,
  localDate,
  monthDays,
  monthOf,
  startOfLocalDay,
  teamToday,
} from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { Policy } from "@/shared/domain/policy";
import { OPEN_STAGES } from "@/shared/domain/values";
import { staffActor } from "@/shared/lib/auth/actor";
import {
  EDIT_CAPTAIN_COST,
  moneyLens,
  SEE_COMMISSIONS,
  SEE_ECONOMICS,
  SEE_PAYOUTS,
} from "@/shared/lib/auth/money-access";
import { claimsTrips, hasAdminRole, type PermissionRequest } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import config from "@/shared/lib/config";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { personInitials } from "@/shared/lib/utils/people-display";
import {
  canonicalHref,
  resolveCanonicalPerson,
  rolesOfPerson,
  toPersonListRow,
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
} from "./people.types";
import { brokerInfoFor, brokerPanelFor, captainTripCost } from "./domain/people-money";
import { newGuestSchema, peopleListSchema, unsubscribePersonSchema } from "./people.validation";
import {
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
  type CaptainDetailsRow,
} from "./queries/people.reads";
import { dayWords } from "@/shared/domain/when-words";

/**
 * The Directory (PORTALS 9.6; People until 2026-12-21): everyone KOS deals with, and one
 * page per person. Admins (the user, customer and owner permissions). A
 * person's page takes a customer, user or broker id and sends the others to
 * the one canonical id (PORTALS 3.4); owner records have their own page,
 * the owner face (owner-face.data.ts).
 */

/** How many trips and leads a person page lists. */
const LISTED = 50;
/** The captain and crew Work block looks this far ahead. */
const WORK_DAYS = 30;
/** Who may take a guest off marketing email from their page. */
const UNSUBSCRIBE_GUEST = { customer: ["edit", "view-all"] } satisfies PermissionRequest;

const stripeCustomerHref = (id: string | null) =>
  id ? `https://dashboard.stripe.com${config.stripeLive ? "" : "/test"}/customers/${id}` : null;

/** Local midnight on a team-zone date. */
const teamDay = (d: string) => startOfLocalDay(d, DEFAULT_TIMEZONE);

function paidBy(n: { payoutMethod: "STRIPE" | "ZELLE" | null; stripeReady: boolean }): PaidBy {
  if (n.payoutMethod === "ZELLE") return "ZELLE";
  if (n.payoutMethod === "STRIPE" && n.stripeReady) return "DIRECT_DEPOSIT";
  return "NOT_SET";
}

/** A license running out within this many days reads amber. */
const LICENSE_SOON_DAYS = 60;

/**
 * A captain's license as the list and their page say it: the day it runs
 * out, on KOS's home clock, and whether trips can use it. It's good through
 * its last day.
 */
function licenseOf(
  expiresAt: Date | null,
  now: Date
): Pick<PersonCaptain, "licenseExpiry" | "license"> {
  const licenseExpiry = expiresAt ? licenseExpiryDay(expiresAt) : null;
  const today = teamToday(now);
  return {
    licenseExpiry,
    license:
      licenseExpiry === null
        ? "missing"
        : licenseExpiry < today
          ? "expired"
          : diffDays(licenseExpiry, today) <= LICENSE_SOON_DAYS
            ? "soon"
            : "ok",
  };
}

/** One page of the Directory list, with the numbers its pill shows. */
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
    // How an owner is paid and what they're owed now are payouts: only for who may see them.
    const payouts = can(me, SEE_PAYOUTS);
    const balances = payouts ? await ownerBalances(db, now) : null;
    for (const r of items) {
      const n = numbers.get(r.id);
      if (!n) continue;
      r.ownerInfo = {
        boats: n.boats,
        paidBy: !payouts ? null : r.keptByKos ? "NOT_SET" : paidBy(n),
        // KOS fleet isn't paid out, so it never owes itself anything.
        owedNowCents: r.keptByKos ? 0 : (balances?.get(r.id)?.owedNowCents ?? 0),
        invited: n.openInvites > 0,
        people: n.people,
      };
    }
  } else if (f.pill === "crew") {
    const month = monthDays(monthOf(today));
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
      r.crewInfo = {
        captain: r.roles.includes("captain"),
        nextTripAt: n.nextTripAt,
        tripsThisMonth: n.tripsThisMonth,
        ...licenseOf(n.licenseExpiresAt, now),
      };
    }
  } else if (f.pill === "broker") {
    const numbers = await brokerNumbers(
      db,
      ids((r) => r.brokerId)
    );
    // Owed and paid this year by Commissions' rule, as each broker's page shows them. The
    // rate, owed and paid are commission:view-all's (brokerInfoFor).
    const commissions = can(me, SEE_COMMISSIONS);
    const totals: Awaited<ReturnType<typeof loadBrokerTotals>> = commissions
      ? await loadBrokerTotals(db, {}, now)
      : new Map();
    for (const r of items) {
      const n = r.brokerId ? numbers.get(r.brokerId) : undefined;
      if (!n) continue;
      const t = totals.get(r.brokerId!);
      r.brokerInfo = brokerInfoFor(
        {
          commissionBps: n.defaultCommissionBps,
          notEarning: notEarning({
            isTeam: n.isTeam,
            userId: r.userId,
            // The row's chips, a label: the Brokers pill already leaves out every staff
            // login (PORTAL_ROLES, people.reads.ts).
            loginIsAdmin: hasAdminRole(r.roles),
          }),
          owedCents: t ? owedOf(t) : 0,
          paidThisYearCents: t?.paidThisYearCents ?? 0,
        },
        commissions
      );
    }
  }

  return {
    pill: f.pill,
    rows: items,
    total,
    page: f.page,
    pageSize: f.pageSize,
    now,
    money: { payouts: can(me, SEE_PAYOUTS), commissions: can(me, SEE_COMMISSIONS) },
  };
}

/** A captain's details; their usual trip cost only as `may` allows (captainTripCost). */
function captainVM(
  c: CaptainDetailsRow,
  now: Date,
  may: { see: boolean; edit: boolean }
): PersonCaptain {
  return {
    status: c.status,
    licenseType: c.licenseType,
    licenseNumber: c.licenseNumber,
    ...licenseOf(c.licenseExpiry, now),
    uscg: c.uscg,
    maxPassengers: c.maxPassengers,
    ...captainTripCost(c.defaultTripCostCents, may),
    notes: c.adminNotes,
  };
}

function brokerVM(b: BrokerRecord): PersonBroker {
  return {
    id: b.id,
    name: b.name,
    email: b.email,
    phone: b.phone,
    notes: b.notes,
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
  // Someone on the mailing list only is the same person: their next sign-in joins the two.
  const clash = holder !== null && !(await isListOnlyCustomer(db, holder.id));
  return { to: customer.email, until: clash ? "sorted-out" : "signed-in" };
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
  const scope = { userId: me.id, viewAll: true };
  // The trips' flags go to the browser: no owner-pay flag without the economics (flagsForViewer).
  const economics = can(me, SEE_ECONOMICS);
  const boardRows = async (ids: string[], policy: Policy): Promise<BoardRow[]> =>
    ids.length === 0
      ? []
      : (await getBoardRows(db, ids, now, policy)).map((r) => ({
          ...r,
          attention: flagsForViewer(r.attention, economics),
        }));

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
  const trips = await boardRows(theirs.ids, policy);
  const allLeads = customer ? await listCustomerLeads(db, customer.id, LISTED) : [];
  // A converted lead is its trip, listed already.
  const leads = allLeads.filter((l) => l.status !== "CONVERTED");

  // Only on the mailing list so far: not a guest until they sign up, ask or book.
  const listOnly =
    customer !== null &&
    isListOnly({
      source: customer.source,
      hasLogin: customer.userId !== null,
      hasTrip: theirs.total > 0,
      hasLead: allLeads.length > 0,
    });
  // Whether marketing email reaches them, by the mailing list's own rule.
  const standing = customer ? await marketingStanding(db, customer.id) : null;

  const userRoles = account?.roles ?? [];
  const roles = rolesOfPerson({
    userRoles,
    brokerRecordOnly: person.kind === "broker",
    ownerMember: (account?.owners ?? []).some((o) => !o.isHouse),
    hasCustomer: customer !== null,
    dealings: theirs.total > 0 || allLeads.length > 0,
    listOnly,
  });

  // Who takes trips (the team, trip:claim, or a broker): the open trips assigned to them,
  // less their own (listed in Trips).
  const takesTrips = claimsTrips(userRoles) || userRoles.includes("broker");
  const assignedIds = takesTrips
    ? await listTripIds(
        db,
        { staff: userId!, stages: [...OPEN_STAGES], sort: "start", page: 1, pageSize: LISTED },
        scope
      )
    : null;
  const ownTrips = new Set(theirs.ids);
  const assignedRows = assignedIds ? await boardRows(assignedIds.ids, policy) : [];
  const assigned = assignedIds
    ? { rows: assignedRows.filter((r) => !ownTrips.has(r.tripId)), total: assignedIds.total }
    : null;
  // A broker's open trips stay theirs when they're deactivated: the dialog lists them.
  const brokerOpenTrips =
    assignedIds && userRoles.includes("broker")
      ? {
          trips: assignedRows.map((r) => ({
            tripId: r.tripId,
            tripRef: r.tripRef,
            customerName: r.customerName,
            day: r.boats[0] ? dayWords(r.boats[0].startsAt, r.timezone, now) : null,
          })),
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
  // The trips ⋯ Stop being a captain / Stop being crew would take them off, for each job they hold.
  const jobsAs = async (job: Job) =>
    userId && userRoles.includes(job)
      ? upcomingJobsFrom(await listUpcomingJobBoats(db, userId, job, now), now)
      : null;
  const jobs = { captain: await jobsAs("captain"), crew: await jobsAs("crew") };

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

  // The broker record while they're a broker (a record with no login always is); a former
  // broker's, whose role was taken away, isn't.
  const broker = brokerRow && roles.includes("broker") ? brokerVM(brokerRow) : null;
  // The Broker panel goes with a login: loadBrokerPanel says whether it shows, and how (a former
  // broker's too, while they're owed or were paid this year). A record with no login has none.
  const panel = brokerRow?.userId
    ? await loadBrokerPanel(db, { brokerId: brokerRow.id, userId: brokerRow.userId }, now)
    : null;
  // Its rate, Zelle, owed and paid are commission:view-all's (brokerPanelFor).
  const brokerPanel = panel?.show ? brokerPanelFor(panel, can(me, SEE_COMMISSIONS)) : null;

  // Their guest record's timeline, a broker's edits (rate, Zelle, contact) and their login's
  // access (roles, deactivation), with only the money the viewer may see (timelineForViewer: a
  // broker's rate and Zelle are commission:view-all's).
  const customerTimeline = customer ? await listTimeline(db, { customerId: customer.id }) : [];
  const brokerTimeline = brokerRow ? await listTimeline(db, { brokerId: brokerRow.id }) : [];
  const loginTimeline = userId ? await listTimeline(db, { subjectUserId: userId }) : [];
  const timeline = timelineForViewer(
    [...customerTimeline, ...brokerTimeline, ...loginTimeline].sort(
      (a, b) => b.at.getTime() - a.at.getTime()
    ),
    moneyLens((request) => can(me, request))
  );

  // A guest's email follows their login's when it's a real address (relay and stand-in ones aren't).
  const loginAddress = normalizeEmail(account?.email);
  const emailFollowsLogin =
    customer !== null && loginAddress !== null && isFollowableAddress(loginAddress);
  const tripEmailLag =
    customer && account && emailFollowsLogin ? await tripEmailLagOf(customer, account) : null;

  // Someone else's staff or broker login is a super admin's to change, and one on an owner's
  // team needs owner:members (user.data.ts, loginLockedFor).
  const lockFacts = account && {
    isSelf: userId === me.id,
    mayManageTeam: can(me, { team: ["manage"] }),
    mayManageOwnerTeams: can(me, OWNER_MEMBERS),
    roles: account.roles,
    onOwnerTeam: account.owners.some((o) => !o.isHouse),
  };
  const teamLoginLocked = lockFacts !== null && loginLockedFor(lockFacts);
  const editLogin = can(me, { user: ["update"] }) && !teamLoginLocked;
  // Captain and crew: Operations only on a login they may change, never their own (profiles.data.ts).
  const crewJobs =
    can(me, CREW_JOBS) &&
    (lockFacts === null ||
      !crewJobsLockedFor({ ...lockFacts, maySetRoles: can(me, { user: ["set-role"] }) }));

  const deleting = await mayDelete(me, {
    kind: person.kind,
    customer,
    userId,
    account,
    brokerRow,
  });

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
    initials: personInitials(name),
    image: account?.profileImage ?? null,
    roles,
    deactivated: account?.deactivated ?? (brokerRow ? !brokerRow.isActive : false),
    email: customer?.email ?? account?.email ?? brokerRow?.email ?? null,
    phone: customer?.phone ?? account?.phoneNumber ?? brokerRow?.phone ?? null,
    hasLogin: account !== null,
    listOnly,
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
          marketingConsentAt: customer.marketingConsentAt,
          marketingConsentSource: customer.marketingConsentSource,
          marketingUnsubscribedAt: customer.marketingUnsubscribedAt,
          marketingWhyNot: standing?.whyNot ?? null,
          marketingSmsConsentAt: customer.marketingSmsConsentAt,
          marketingSmsConsentSource: customer.marketingSmsConsentSource,
          marketingSmsWhyNot: standing?.whyNotTexted ?? null,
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
    brokerPanel,
    trips,
    tripsTotal: theirs.total,
    leads,
    assigned,
    brokerOpenTrips,
    crewWork,
    jobs,
    captain: captainRow
      ? captainVM(captainRow, now, {
          see: can(me, SEE_ECONOMICS),
          edit: can(me, EDIT_CAPTAIN_COST),
        })
      : null,
    crew: crewRow ? { notes: crewRow.adminNotes } : null,
    owners: account?.owners ?? [],
    timeline,
    stripeHref: stripeCustomerHref(customer?.stripeCustomerId ?? account?.stripeCustomerId ?? null),
    brokerChoices,
    can: {
      moveClient,
      unsubscribe: customer !== null && can(me, UNSUBSCRIBE_GUEST),
      editLogin,
      // Never your own: Account settings changes it, with a code (user.data.ts updateUserDetails).
      editLoginEmail: editLogin && can(me, { user: ["set-email"] }) && userId !== me.id,
      deactivate: editLogin && can(me, { user: ["ban"] }),
      crewJobs,
      setRoles: can(me, { team: ["manage"] }),
      editCommission: can(me, { commission: ["manage"] }),
      isSelf: userId === me.id,
      delete: deleting.allowed,
      deleteBlockedBy: deleting.blockedBy,
      deactivateRecord:
        person.kind === "broker" &&
        brokerRow?.userId === null &&
        can(me, { commission: ["manage"] }),
    },
  };
  return { page };
}

/**
 * Whether the viewer may use the page's Delete (PersonPageVM can.delete):
 * the doors' own rules (customers.data.ts deleteGuest, user.data.ts
 * deleteUser, brokers.data.ts), so Delete shows only when it would work.
 * `blockedBy`: when the only thing keeping them is something someone can
 * lift (their place on an owner's team, or a broker's client an admin may
 * not delete), the sentence the page says in Delete's place.
 */
async function mayDelete(
  me: SessionUser,
  p: {
    kind: PersonPageVM["kind"];
    customer: { id: string } | null;
    userId: string | null;
    account: AdminUserAccount | null;
    brokerRow: BrokerRecord | null;
  }
): Promise<{ allowed: boolean; blockedBy: string | null }> {
  const no = { allowed: false, blockedBy: null };
  // Their login: user:delete, someone else's staff or broker login a super admin's, never your own.
  const mayDeleteLogin =
    p.account !== null &&
    p.userId !== me.id &&
    can(me, { user: ["delete"] }) &&
    (!isTeamLogin(p.account.roles) || can(me, { team: ["manage"] }));

  if (p.kind === "customer" && p.customer) {
    if (!can(me, { customer: ["edit", "view-all", "delete"] })) return no;
    const history = await guestHistory(db, p.customer.id);
    if (!history) return no;
    const viewer = { mayDeleteClient: can(me, { commission: ["manage"] }) };
    // With a login, the login's rules too: theirs to delete, no history apart from this record.
    const loginClear =
      p.userId === null ||
      (mayDeleteLogin &&
        (await userService.hasNoRecords(p.userId, { apartFromCustomer: p.customer.id })));
    if (guestDeleteBlock(history, viewer)) {
      return { allowed: false, blockedBy: loginClear ? liftableGuestBlock(history, viewer) : null };
    }
    return { allowed: loginClear, blockedBy: null };
  }
  if (p.kind === "user" && p.account && p.userId) {
    // hasNoRecords (canDelete) counts their broker record's commissions and clients.
    if (!mayDeleteLogin || !p.account.canDelete) return no;
    if (await onOwnerTeam(db, p.userId)) return { allowed: false, blockedBy: ON_OWNER_TEAM };
    return { allowed: true, blockedBy: null };
  }
  if (p.kind === "broker" && p.brokerRow && p.brokerRow.userId === null) {
    if (!can(me, { commission: ["manage"] })) return no;
    const kept = await brokerHistory(db, p.brokerRow.id);
    return { allowed: kept.commissions === 0 && kept.clients === 0, blockedBy: null };
  }
  return no;
}

/** One read per request: the page and its tab title share it. */
export const getPersonPage = cache(readPersonPage);

/**
 * What Add person offers the viewer besides a guest, captain, crew member and
 * owner: a broker, for a super admin (a broker adds a client with a trip or
 * lead). KOS's own staff are invited from Settings > Workspace members. Null for staff who
 * can't add a guest (Finance, which only reads the Directory): no + and no sheet.
 */
export async function getAddPersonChoices(): Promise<AddPersonChoices | null> {
  const me = await assertCan({ portal: ["admin"] });
  if (!can(me, { customer: ["edit", "view-all"] })) return null;
  return {
    broker: can(me, { team: ["manage"], commission: ["manage"] }),
  };
}

/**
 * Add person, guest: finds them by email or phone first, so nobody is added
 * twice. `listOnly`: they were on the mailing list and still only that, so
 * the Directory lists them from their first trip or lead.
 */
export async function addGuest(
  raw: unknown
): Promise<{ customerId: string; created: boolean; listOnly: boolean }> {
  const me = await assertCan({ customer: ["edit", "view-all"] });
  const input = parseOrThrow(newGuestSchema, raw);
  const { customerId, created } = await runUseCase(
    findOrCreateCustomer,
    { name: input.name, email: input.email || null, phone: input.phone || null, source: "staff" },
    staffActor(me)
  );
  return { customerId, created, listOnly: !created && (await isListOnlyCustomer(db, customerId)) };
}

/**
 * The person page's Unsubscribe: the team (staff who can edit any guest)
 * takes someone off marketing email, or marketing SMS, who asked them to, as
 * the Mailing list's own Unsubscribe does. Only the person can put themselves
 * back on. A broker is told it's the team's.
 */
export async function unsubscribePerson(raw: unknown): Promise<void> {
  const me = await assertCan({ customer: ["edit"] });
  if (!can(me, UNSUBSCRIBE_GUEST)) throw new AccessDenied("Only the KOS team can do that.");
  const { customerId, from } = parseOrThrow(unsubscribePersonSchema, raw);
  await runUseCase(
    recordConsent,
    { customerId, kind: from, given: false, source: staffConsentSource(me.id) },
    staffActor(me)
  );
}
