import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, ilike, inArray, or } from "drizzle-orm";
import { db } from "@/database/client";
import {
  brokers,
  captainProfiles,
  commissions,
  customers,
  events,
  inquiries,
  messages,
  tripBoats,
  trips,
  users,
} from "@/database/schema";
import { NOT_YOUR_CLIENT } from "@/features/customers/domain/guest-box";
import { LEAD_BECAME_TEAMS } from "@/features/inquiries/domain/inquiry-status";
import { submitInquiry } from "@/features/inquiries/use-cases";
import { alertTeam } from "@/features/messaging/alerts";
import { LANES } from "@/features/pipeline/domain/lanes";
import { initialDraft, saveTripInput } from "@/features/trips/components/composer/composer-state";
import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { systemActor } from "@/shared/lib/auth/actor";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { formatBps, formatCents } from "@/shared/money/cents";
import {
  brokerLogin,
  makeBoat,
  makeBroker,
  makeCaptain,
  makeClient,
  makeStaff,
  outside,
  sessionOf,
  tripBoatsOf,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

/**
 * Two brokers and KOS, and what one broker's portal lets through about the
 * others (BUSINESS-RULES 13.3–13.4, PORTALS 5.1, section 9).
 * - Broker A and broker B each have a client with a trip and leads (theirs,
 *   one the team logged for them, one from the website); KOS has a guest with
 *   trips and leads; A and B each have a booked trip with a commission.
 * - Every page A has reads through its own door (Messages and their trip's
 *   messages among them), and each payload, written out, holds nothing of
 *   B's or KOS's: no guest, name, email, phone, id, trip number, lead, rate
 *   or commission. Their trips and holds are only Busy on the Calendar;
 *   their trips, their messages, leads and old deal links are "not found";
 *   searches, the guest box and the composer find none of them; the alert
 *   emails A gets are about A's own work.
 * - Nothing A's own doors write to reaches B's or KOS's trips, boats,
 *   leads or guests; an admin in the broker portal, a retired broker and a
 *   login with no record see nothing of anyone's either.
 * - The team's people doors refuse A: no person page (so no one's Broker
 *   panel, B's rate or Zelle), People, Broker rates or Commissions; no
 *   adding a broker, setting a rate or Zelle (A's own too), deactivating or
 *   deleting a broker record, stopping a captain, or deleting a guest (A's
 *   own client too) or a login. Nothing changes.
 * - A super admin moves A's client to B: A keeps the old trip and leads,
 *   and B sees nothing of them. A's lead the team then builds for B stays
 *   A's to read, naming no trip; their other one can't be built. A trip and
 *   lead the super admin moves to B show each side only their own (B reads
 *   the trip's messages without A's).
 */

const ALREADY_A_GUEST = "Already a KOS guest. Ask the team.";
const ALERTS = "alerts@kos.test";
const NY = "America/New_York"; // the fixtures' boats are in Miami
const FOUNDER: Role[] = ["admin", "superadmin"];
const A_RATE = 1500;
const B_RATE = 2350;
/** The days the world's trips are on: A's, B's booked and held, KOS's booked and held. */
const DAYS = { a: 40, b: 41, bHeld: 42, kos: 43, kosHeld: 44 } as const;

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));

vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied } = await import("@/shared/lib/errors");
  const signedIn = async () => {
    if (!session.user) throw new AccessDenied("Not signed in", 401);
    return session.user;
  };
  return {
    assertSignedIn: signedIn,
    assertCan: async (request: Parameters<typeof rolesCan>[1]) => {
      const user = await signedIn();
      if (!rolesCan(user.roles, request)) throw new AccessDenied();
      return user;
    },
    can: (user: SessionUser, request: Parameters<typeof rolesCan>[1]) =>
      rolesCan(user.roles, request),
    hasRole: (user: SessionUser, role: Role) => user.roles.includes(role),
  };
});

// The actions revalidate pages; there's no Next request here.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const tripDoor = await import("@/features/trips/trip.data");
const { createTripAction, searchCustomersAction } = await import("@/features/trips/trip.actions");
const leadDoor = await import("@/features/inquiries/inquiries.data");
const { saveLeadAction } = await import("@/features/inquiries/inquiries.actions");
const { getPipeline, getPipelineChoices } = await import("@/features/pipeline/pipeline.data");
const { getFleetCalendar } = await import("@/features/availability/fleet-calendar.data");
const { findFreeBoats } = await import("@/features/availability/free-boats.data");
const { getMyClients } = await import("@/features/customers/clients.data");
const { addClientAction } = await import("@/features/customers/clients.actions");
const { setClientBrokerAction } = await import("@/features/customers/customers.actions");
const { deleteGuest, updateCustomer } = await import("@/features/customers/customers.data");
const { getBrokerRates, getCommissionsBoard, getMyEarnings } = await import(
  "@/features/commissions/commissions.data"
);
const brokerDoor = await import("@/features/commissions/brokers.data");
const { getPersonPage, listPeoplePage } = await import("@/features/people/people.data");
const { endJob } = await import("@/features/profiles/profiles.data");
const { getMyCrewTrips } = await import("@/features/profile/profile.data");
const { deleteUser } = await import("@/features/users/user.data");
const { searchBroker } = await import("@/features/admin/admin-search.data");
const { getNeedsYou } = await import("@/features/reports/needs-you.data");
const { assignTripFromBoard, getAssignChoices } = await import("@/features/trips/trips-board.data");
const chatDoor = await import("@/features/chat/chat.data");

const savedAlertEmail = process.env.ADMIN_ALERT_EMAIL;
afterAll(() => {
  if (savedAlertEmail === undefined) delete process.env.ADMIN_ALERT_EMAIL;
  else process.env.ADMIN_ALERT_EMAIL = savedAlertEmail;
});

function signIn(who: { userId: string }, roles: Role[] = ["broker"]): void {
  session.user = sessionOf(who.userId, roles);
}

// ---------------------------------------------------------------------------
// What must not get through, and how it would read in a payload.
// ---------------------------------------------------------------------------

/** One thing a broker must never see, and whether a written-out payload holds it. */
interface Secret {
  what: string;
  found: (payload: string) => boolean;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pattern = (what: string, re: RegExp): Secret => ({ what, found: (p) => re.test(p) });

/** A name, an email, an id or a note, whole: "Client client-x-1" isn't in "Client client-x-12". */
const word = (what: string, s: string): Secret =>
  pattern(what, new RegExp(`${escape(s)}(?![\\w-])`, "i"));

/** A phone as typed, or its ten digits however they're dressed. */
function phone(what: string, p: string): Secret[] {
  const digits = p.replace(/\D/g, "").slice(-10);
  return [
    word(what, p),
    { what: `${what} (digits)`, found: (s) => s.replace(/\D/g, "").includes(digits) },
  ];
}

/** "KOS-1042", or the trip's number as a field. */
const tripNumber = (what: string, n: number): Secret =>
  pattern(what, new RegExp(`${escape(formatTripRef(n))}(?!\\d)|"number":${n}(?!\\d)`));

/** An amount, as cents in a field or as money words. */
function amount(what: string, cents: number): Secret {
  const words = [formatCents(cents), formatCents(cents, { showZeroCents: false })];
  return pattern(
    what,
    new RegExp(`[:\\[,]${cents}(?![\\d.])|(${words.map(escape).join("|")})(?![\\d.,])`)
  );
}

/** A rate, as "23.5%" or as basis points in a field. */
const rate = (what: string, bps: number): Secret =>
  pattern(what, new RegExp(`(?<![\\d.])${escape(formatBps(bps))}|[:\\[,]${bps}(?![\\d.])`));

/** The payload written out; a Map or a Set as its entries, so nothing hides in "{}". */
function written(payload: unknown): string {
  return (
    JSON.stringify(payload, (_key, value: unknown) =>
      value instanceof Map ? [...value] : value instanceof Set ? [...value] : value
    ) ?? ""
  );
}

function leaked(payload: unknown, secrets: readonly Secret[]): string[] {
  const text = written(payload);
  return secrets.filter((s) => s.found(text)).map((s) => s.what);
}

/** Each named payload holds none of the secrets. */
function expectClean(payloads: Record<string, unknown>, secrets: readonly Secret[]): void {
  for (const [page, payload] of Object.entries(payloads)) {
    expect(leaked(payload, secrets), page).toEqual([]);
  }
}

/** The door says "not found" (404), and its words name nothing of theirs. */
async function expectNotFound(what: string, read: Promise<unknown>, secrets: readonly Secret[]) {
  const error = await read.then(
    () => null,
    (e: unknown) => e
  );
  expect(error, what).toBeInstanceOf(AccessDenied);
  expect((error as AccessDenied).status, what).toBe(404);
  expect(leaked((error as Error).message, secrets), what).toEqual([]);
}

/** The door refuses (AccessDenied), and its words name nothing of theirs. */
async function expectRefused(what: string, call: Promise<unknown>, secrets: readonly Secret[]) {
  const error = await call.then(
    () => null,
    (e: unknown) => e
  );
  expect(error, what).toBeInstanceOf(AccessDenied);
  expect(leaked((error as Error).message, secrets), what).toEqual([]);
}

/** Someone's work a broker mustn't see: what gives it away, and how they could ask for it. */
interface Party {
  secrets: Secret[];
  /** What a broker could type into a search to look for it. */
  searches: string[];
  /** Guests' email and phone, as a broker could type them into the guest box. */
  contacts: { email: string; phone: string }[];
  customerIds: string[];
  tripIds: string[];
  /** Each trip's boats: old deal links were these, and the boat doors take them. */
  tripBoatIds: string[];
  leadIds: string[];
}

type Broker = Awaited<ReturnType<typeof makeBroker>>;
type Guest = Awaited<ReturnType<typeof makeClient>>;
interface Trip {
  tripId: string;
  number: number;
  tripBoatIds: string[];
}
interface Lead {
  inquiryId: string;
  message: string;
}

function party(
  label: string,
  o: {
    broker?: Broker & { rateBps: number; commissionCents: number[]; zelle: string };
    guests?: Guest[];
    trips: Trip[];
    leads: Lead[];
  }
): Party {
  const broker = o.broker;
  const guests = o.guests ?? [];
  return {
    secrets: [
      ...(broker
        ? [
            word(`${label}'s name`, broker.name),
            word(`${label}'s email`, broker.email),
            word(`${label}'s login id`, broker.userId),
            word(`${label}'s broker record id`, broker.brokerId),
            rate(`${label}'s rate`, broker.rateBps),
            word(`${label}'s Zelle`, broker.zelle),
            ...broker.commissionCents.map((c) => amount(`${label}'s commission`, c)),
          ]
        : []),
      ...guests.flatMap((g) => [
        word(`${label}'s guest's name`, g.name),
        word(`${label}'s guest's email`, g.email),
        ...phone(`${label}'s guest's phone`, g.phone),
        word(`${label}'s guest's id`, g.customerId),
      ]),
      ...o.trips.flatMap((t) => [
        word(`${label}'s trip id`, t.tripId),
        tripNumber(`${label}'s ${formatTripRef(t.number)}`, t.number),
        ...t.tripBoatIds.map((id) => word(`${label}'s trip boat id`, id)),
      ]),
      ...o.leads.flatMap((l) => [
        word(`${label}'s lead id`, l.inquiryId),
        word(`${label}'s lead's message`, l.message),
      ]),
    ],
    searches: [
      ...(broker ? [broker.name, broker.email] : []),
      ...guests.flatMap((g) => [g.name, g.email, g.phone]),
      ...o.trips.map((t) => formatTripRef(t.number)),
      ...o.leads.map((l) => l.message),
    ],
    contacts: guests.map((g) => ({ email: g.email, phone: g.phone })),
    customerIds: guests.map((g) => g.customerId),
    tripIds: o.trips.map((t) => t.tripId),
    tripBoatIds: o.trips.flatMap((t) => t.tripBoatIds),
    leadIds: o.leads.map((l) => l.inquiryId),
  };
}

// ---------------------------------------------------------------------------
// The world: two brokers and KOS, on one boat.
// ---------------------------------------------------------------------------

async function world(o: { alerts: boolean }) {
  process.env.ADMIN_ALERT_EMAIL = ALERTS;
  const admin = await makeStaff();
  const founder = await makeStaff(FOUNDER);
  const a = await makeBroker({ rateBps: A_RATE });
  const b = await makeBroker({ rateBps: B_RATE });
  // Each one's own Zelle (the Broker panel's, and their Earnings').
  const zelle = { a: `${unique("zelle-a")}@zelle.test`, b: `${unique("zelle-b")}@zelle.test` };
  for (const [broker, contact] of [
    [a, zelle.a],
    [b, zelle.b],
  ] as const) {
    await inTransaction((tx) =>
      tx.update(brokers).set({ zelleContact: contact }).where(eq(brokers.id, broker.brokerId))
    );
  }
  const { boatId } = await makeBoat();
  const aClient = await makeClient(a.brokerId);
  const bClient = await makeClient(b.brokerId);
  const kosGuest = await makeClient(null);

  // Through the doors the composer calls: a quote sent, so a trip not yet booked is held.
  const trip = async (customerId: string, days: number): Promise<Trip> => {
    const made = await tripDoor.createTrip({
      customer: { customerId },
      boats: [{ boatId, ...tripWindow(days), guestCount: 6 }],
      channel: "PHONE",
      send: { email: true, sms: false },
    });
    return {
      tripId: made.tripId,
      number: made.number,
      tripBoatIds: (await tripBoatsOf(made.tripId)).map((tb) => tb.id),
    };
  };
  const lead = async (customerId: string, portal: "admin" | "broker"): Promise<Lead> => {
    const message = `Sunset cruise ${unique("ask")}`;
    const saved = await leadDoor.saveLead(
      { customer: { customerId }, channel: "INSTAGRAM", message },
      portal
    );
    return { inquiryId: saved.inquiryId, message };
  };
  /** The website's contact form, the guest found by their email. */
  const website = async (email: string): Promise<Lead> => {
    const message = `Website ask ${unique("ask")}`;
    const made = await runUseCase(
      submitInquiry,
      {
        contact: { name: "Website Guest", email, source: "inquiry" },
        channel: "WEBSITE",
        websiteForm: "CONTACT",
        message,
      },
      systemActor("public form")
    );
    return { inquiryId: made.inquiryId, message };
  };

  signIn(a);
  const aTrip = await trip(aClient.customerId, DAYS.a);
  const aLeads = [await lead(aClient.customerId, "broker")];
  signIn(b);
  const bTrip = await trip(bClient.customerId, DAYS.b);
  const bHeld = await trip(bClient.customerId, DAYS.bHeld);
  const bLeads = [await lead(bClient.customerId, "broker")];
  signIn(admin, ["admin"]);
  const kosTrip = await trip(kosGuest.customerId, DAYS.kos);
  const kosHeld = await trip(kosGuest.customerId, DAYS.kosHeld);
  const kosLeads = [await lead(kosGuest.customerId, "admin")];
  // The team logs a lead for each broker's client: it's that broker's.
  aLeads.push(await lead(aClient.customerId, "admin"));
  bLeads.push(await lead(bClient.customerId, "admin"));
  aLeads.push(await website(aClient.email));
  bLeads.push(await website(bClient.email));
  kosLeads.push(await website(kosGuest.email));
  // Booked: A's and B's commissions are written at their rates.
  for (const t of [aTrip, bTrip, kosTrip]) {
    await tripDoor.reserveWithoutPayment({ tripId: t.tripId, reason: "Pays on the day" });
  }
  const owed = await db
    .select({ brokerId: commissions.brokerId, amountCents: commissions.amountCents })
    .from(commissions)
    .where(inArray(commissions.tripId, [aTrip.tripId, bTrip.tripId, kosTrip.tripId]));
  const commissionOf = (broker: Broker) =>
    owed.filter((c) => c.brokerId === broker.brokerId).map((c) => c.amountCents);
  expect(commissionOf(a)).toHaveLength(1);
  expect(commissionOf(b)).toHaveLength(1);
  expect(owed).toHaveLength(2);

  // Each booked trip's messages: the team writes to its guest, and each broker to their own client.
  const write = (tripId: string, body: string) =>
    chatDoor.sendMessage({ tripId, side: "team", messageId: randomUUID(), body });
  for (const [t, guest] of [
    [aTrip, aClient],
    [bTrip, bClient],
    [kosTrip, kosGuest],
  ] as const) {
    await write(t.tripId, `Hello ${guest.name}, your boat is booked.`);
  }
  for (const [broker, t] of [
    [a, aTrip],
    [b, bTrip],
  ] as const) {
    signIn(broker);
    await write(t.tripId, `It's ${broker.name} (${broker.email}), your broker.`);
  }

  if (o.alerts) {
    // Every alert a broker can get, about each one's work, and one about A's own trip.
    const about = [
      { tripId: bTrip.tripId, guest: bClient },
      { tripId: kosTrip.tripId, guest: kosGuest },
      { inquiryId: bLeads[0].inquiryId, guest: bClient },
      { inquiryId: kosLeads[0].inquiryId, guest: kosGuest },
    ];
    for (const { guest, ...on } of about) {
      for (const kind of ["new_inquiry", "reply_due", "request_to_book", "overdue"]) {
        await alertTeam({
          kind,
          subject: `${kind}: ${guest.name}`,
          heading: kind,
          lines: [
            { label: "Email", value: guest.email },
            { label: "Phone", value: guest.phone },
          ],
          ...on,
          dedupeKey: `team:${unique("leak")}:${kind}`,
        });
      }
    }
    await alertTeam({
      kind: "reply_due",
      subject: `reply_due: ${aClient.name}`,
      heading: "reply_due",
      lines: [{ label: "Email", value: aClient.email }],
      tripId: aTrip.tripId,
      dedupeKey: `team:${unique("leak")}:reply_due`,
    });
  }
  session.user = null;

  const brokerOf = (broker: Broker) => ({
    ...broker,
    rateBps: broker === a ? A_RATE : B_RATE,
    commissionCents: commissionOf(broker),
    zelle: broker === a ? zelle.a : zelle.b,
  });
  const firstDay = localDate(tripWindow(DAYS.a).startsAt, NY);
  return {
    admin,
    founder,
    a,
    b,
    aClient,
    bClient,
    kosGuest,
    aTrip,
    aLeads,
    bTrip,
    bLeads,
    kosTrip,
    kosLeads,
    /** The Calendar's first day, and the days Find a free boat looks at. */
    from: firstDay,
    findDates: Object.values(DAYS).map((d) => localDate(tripWindow(d).startsAt, NY)),
    /** B's and KOS's work: nothing of it may reach A. */
    bSide: party("B", {
      broker: brokerOf(b),
      guests: [bClient],
      trips: [bTrip, bHeld],
      leads: bLeads,
    }),
    kosSide: party("KOS", { guests: [kosGuest], trips: [kosTrip, kosHeld], leads: kosLeads }),
    /** A's own, to show the checks find what is there. */
    aSide: party("A", { broker: brokerOf(a), guests: [aClient], trips: [aTrip], leads: aLeads }),
    /** A's work, without the client (who can become someone else's). */
    aWork: party("A", { broker: brokerOf(a), trips: [aTrip], leads: aLeads }),
    /** B, as a broker, without their work. */
    bIdentity: party("B", { broker: brokerOf(b), trips: [], leads: [] }),
    /** A, as a broker, without their work. */
    aIdentity: party("A", { broker: brokerOf(a), trips: [], leads: [] }),
    /** Every email handed to the transport while the world was made (the inbox is cleared per test). */
    delivered: [...outside.emails],
  };
}

type World = Awaited<ReturnType<typeof world>>;

/** Every page of the broker portal, for the signed-in broker, through the pages' own doors. */
async function brokerPages(o: {
  from: string;
  findDates: string[];
  tripIds: string[];
  leadIds: string[];
  customerIds: string[];
}): Promise<Record<string, unknown>> {
  const pages: Record<string, unknown> = {};
  for (const lane of [undefined, ...LANES]) {
    pages[`Trips, ${lane ?? "first"} lane`] = await getPipeline({ lane, limit: 100 }, "broker");
  }
  pages["Trips filters"] = await getPipelineChoices("broker");
  for (const id of o.tripIds) {
    pages[`trip page ${id}`] = await tripDoor.getTripPage(id, "broker");
    pages[`trip messages ${id}`] = await chatDoor.getThread(id, "team");
  }
  pages.Messages = await chatDoor.getInbox("assigned");
  for (const id of o.leadIds) pages[`lead page ${id}`] = await leadDoor.getInquiryPage(id);
  pages.Calendar = await getFleetCalendar({ from: o.from, range: "14", boatIds: null }, "broker");
  for (const date of o.findDates) {
    pages[`Find a free boat ${date}`] = await findFreeBoats(
      { date, start: "10:00", length: "4", guests: 2 },
      "broker"
    );
  }
  pages.Clients = await getMyClients();
  pages.Earnings = await getMyEarnings();
  pages["Needs you"] = await getNeedsYou("broker");
  pages["New trip"] = await tripDoor.getComposerData({}, "broker");
  for (const id of o.customerIds) {
    pages[`New trip for ${id}`] = await tripDoor.getComposerData({ customerId: id }, "broker");
  }
  return pages;
}

/**
 * Their trips, their messages, leads and old deal links don't open, and the
 * composer doesn't start from them.
 */
async function expectNothingOpens(them: Party): Promise<void> {
  for (const id of them.tripIds) {
    await expectNotFound(`trip page ${id}`, tripDoor.getTripPage(id, "broker"), them.secrets);
    await expectNotFound(`trip messages ${id}`, chatDoor.getThread(id, "team"), them.secrets);
    await expectNotFound(
      `message on ${id}`,
      chatDoor.sendMessage({ tripId: id, side: "team", messageId: randomUUID(), body: "Hi" }),
      them.secrets
    );
    await expectNotFound(
      `messages read on ${id}`,
      chatDoor.markRead({ tripId: id, side: "team" }),
      them.secrets
    );
  }
  for (const id of them.leadIds) {
    await expectNotFound(`lead page ${id}`, leadDoor.getInquiryPage(id), them.secrets);
    await expectNotFound(
      `New trip from lead ${id}`,
      tripDoor.getComposerData({ inquiryId: id }, "broker"),
      them.secrets
    );
  }
  for (const id of them.customerIds) {
    const composer = await tripDoor.getComposerData({ customerId: id }, "broker");
    expect(composer.customer, `New trip for ${id}`).toBeNull();
    expect(leaked(composer, them.secrets), `New trip for ${id}`).toEqual([]);
    await expect(getAssignChoices({ customerId: id }), `assign picker for ${id}`).rejects.toThrow(
      AccessDenied
    );
  }
  // /brokers/deals/[id]: an old link to a trip, one of its boats, or a lead leads nowhere.
  for (const id of [...them.tripIds, ...them.tripBoatIds, ...them.leadIds]) {
    expect(await tripDoor.resolveLegacyAdminLink(id, "broker"), `deals/${id}`).toBeNull();
  }
}

/** Nothing a broker could type finds any of it: Trips' search, the top bar's search, the guest box. */
async function expectNothingFound(them: Party): Promise<void> {
  for (const text of them.searches) {
    const list = await getPipeline({ search: text }, "broker");
    expect([...list.rows, ...list.leads], `Trips search "${text}"`).toEqual([]);
    // The search box keeps what was typed.
    expect(leaked({ ...list, search: null }, them.secrets), `Trips search "${text}"`).toEqual([]);
    expect(await searchBroker(text), `search "${text}"`).toEqual([]);
    const box = await searchCustomersAction(text);
    expect(box, `guest box "${text}"`).toMatchObject({ success: true, data: [] });
  }
}

/** Typing their guests' email or phone into the guest box or Add client is refused, naming no one. */
async function expectContactsRefused(them: Party, boatDay: number, boatId: string): Promise<void> {
  for (const { email, phone: tel } of them.contacts) {
    const dressed = tel.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
    for (const typed of [email, tel, dressed]) {
      expect(await searchCustomersAction(typed), `guest box "${typed}"`).toMatchObject({
        success: true,
        data: [],
      });
    }
    for (const contact of [{ email }, { phone: tel }]) {
      const refusals = {
        "New trip": await createTripAction({
          customer: { name: "Someone", ...contact, source: "staff" },
          boats: [{ boatId, ...tripWindow(boatDay), guestCount: 6 }],
          channel: "PHONE",
        }),
        "Save lead": await saveLeadAction(
          { customer: { name: "Someone", ...contact, source: "staff" }, channel: "PHONE" },
          "broker"
        ),
        "Add client": await addClientAction({ name: "Someone", ...contact }),
      };
      for (const [door, result] of Object.entries(refusals)) {
        const what = `${door} with ${Object.values(contact)[0]}`;
        expect(result, what).toMatchObject({ success: false, error: ALREADY_A_GUEST });
        expect(leaked(result, them.secrets), what).toEqual([]);
      }
    }
  }
}

/** The boat the world's trips are on. */
async function boatOf(w: World): Promise<string> {
  const [tb] = await tripBoatsOf(w.aTrip.tripId);
  return tb.boatId;
}

/** What a write would have changed on their side: each row's last change, and their history. */
async function rowsOf(them: Party) {
  const byId = <T extends { id: string }>(rows: T[]) =>
    rows.sort((x, y) => x.id.localeCompare(y.id));
  return {
    trips: byId(
      await db
        .select({ id: trips.id, updatedAt: trips.updatedAt })
        .from(trips)
        .where(inArray(trips.id, them.tripIds))
    ),
    boats: byId(
      await db
        .select({ id: tripBoats.id, boatId: tripBoats.boatId, startsAt: tripBoats.startsAt })
        .from(tripBoats)
        .where(inArray(tripBoats.tripId, them.tripIds))
    ),
    leads: byId(
      await db
        .select({ id: inquiries.id, status: inquiries.status, updatedAt: inquiries.updatedAt })
        .from(inquiries)
        .where(inArray(inquiries.id, them.leadIds))
    ),
    guests: byId(
      await db
        .select({ id: customers.id, name: customers.name, updatedAt: customers.updatedAt })
        .from(customers)
        .where(inArray(customers.id, them.customerIds))
    ),
    events: (
      await db
        .select({ id: events.id })
        .from(events)
        .where(
          or(
            inArray(events.tripId, them.tripIds),
            inArray(events.inquiryId, them.leadIds),
            inArray(events.customerId, them.customerIds)
          )
        )
    ).length,
  };
}

/** The trip a lead became, if any. */
async function tripOfLead(inquiryId: string): Promise<string | null> {
  const [row] = await db.select({ id: trips.id }).from(trips).where(eq(trips.inquiryId, inquiryId));
  return row?.id ?? null;
}

/** How the composer saves: unpriced, nothing sent. */
const SAVE = { canSetOwnerPay: true, priced: false, send: null, acknowledgeWarnings: false };

// ---------------------------------------------------------------------------
// Broker A, against B and KOS.
// ---------------------------------------------------------------------------

describe("Broker A's portal", () => {
  let w: World;
  let pages: Record<string, unknown>;

  beforeAll(async () => {
    w = await world({ alerts: true });
    signIn(w.a);
    pages = await brokerPages({
      from: w.from,
      findDates: w.findDates,
      tripIds: [w.aTrip.tripId],
      leadIds: w.aLeads.map((l) => l.inquiryId),
      customerIds: [w.aClient.customerId],
    });
  });

  it("shows A their own work, which the checks find", () => {
    expect(leaked(pages[`trip page ${w.aTrip.tripId}`], w.aSide.secrets)).toEqual(
      expect.arrayContaining([
        "A's guest's name",
        "A's trip id",
        `A's ${formatTripRef(w.aTrip.number)}`,
        "A's commission",
      ])
    );
    expect(leaked(pages.Clients, w.aSide.secrets)).toEqual(
      expect.arrayContaining([
        "A's guest's email",
        "A's guest's phone",
        "A's guest's phone (digits)",
      ])
    );
    expect(leaked(pages.Earnings, w.aSide.secrets)).toEqual(
      expect.arrayContaining(["A's rate", "A's Zelle", "A's commission", "A's trip id"])
    );
    expect(leaked(pages["Needs you"], w.aSide.secrets)).toContain("A's lead id");
    expect(leaked(pages["Trips, first lane"], w.aSide.secrets)).toContain("A's lead id");
    expect(leaked(pages.Messages, w.aSide.secrets)).toEqual(
      expect.arrayContaining([
        "A's guest's name",
        "A's trip id",
        `A's ${formatTripRef(w.aTrip.number)}`,
      ])
    );
    expect(leaked(pages[`trip messages ${w.aTrip.tripId}`], w.aSide.secrets)).toEqual(
      expect.arrayContaining(["A's name", "A's email", "A's login id", "A's guest's name"])
    );
  });

  it("lists, opens and earns on only A's own trip and leads", async () => {
    signIn(w.a);
    const all = await getPipeline({ search: w.aClient.name }, "broker");
    expect(all.rows.map((r) => r.id)).toEqual([w.aTrip.tripId]);
    expect(all.leads.map((l) => l.id).sort()).toEqual(
      [...new Set(w.aLeads.map((l) => l.inquiryId))].sort()
    );
    const earnings = await getMyEarnings();
    expect(earnings?.lines.map((l) => l.tripId)).toEqual([w.aTrip.tripId]);
    expect(earnings?.opensTripIds).toEqual([w.aTrip.tripId]);
    expect((await getMyClients()).clients.map((c) => c.customerId)).toEqual([w.aClient.customerId]);

    // Old deal links to A's own trip, one of its boats, or a lead still lead there.
    const [boat] = await tripBoatsOf(w.aTrip.tripId);
    const trip = `/brokers/trips/${w.aTrip.tripId}`;
    expect(await tripDoor.resolveLegacyAdminLink(w.aTrip.tripId, "broker")).toBe(trip);
    expect(await tripDoor.resolveLegacyAdminLink(boat.id, "broker")).toBe(trip);
    const lead = w.aLeads[0].inquiryId;
    expect(await tripDoor.resolveLegacyAdminLink(lead, "broker")).toBe(
      `/brokers/trips/leads/${lead}`
    );
    // An admin's old links open anyone's.
    signIn(w.admin, ["admin"]);
    const [theirs] = await tripBoatsOf(w.bTrip.tripId);
    expect(await tripDoor.resolveLegacyAdminLink(theirs.id)).toBe(`/admin/trips/${w.bTrip.tripId}`);
  });

  it("holds nothing of B's or KOS's on any page", () => {
    expectClean(pages, w.bSide.secrets);
    expectClean(pages, w.kosSide.secrets);
  });

  it("shows B's and KOS's trips and holds on the Calendar as just Busy", async () => {
    const boatId = await boatOf(w);
    const calendar = pages.Calendar as Awaited<ReturnType<typeof getFleetCalendar>>;
    const items = calendar.rows.find((r) => r.boatId === boatId)?.items ?? [];
    expect(items.filter((i) => i.tripId === w.aTrip.tripId)).not.toHaveLength(0);
    const busy = items.filter((i) => i.tripId !== w.aTrip.tripId);
    // B's booked and held trips, KOS's booked and held ones.
    expect(busy).toHaveLength(4);
    for (const i of busy) {
      expect(i).toEqual({
        id: expect.any(String),
        boatId,
        kind: "busy",
        startsAt: expect.any(Date),
        endsAt: expect.any(Date),
        tripId: null,
        tripRef: null,
        guestName: null,
        busyKind: null,
        note: null,
        clash: false,
      });
    }
    for (const date of w.findDates.slice(1)) {
      const found = pages[`Find a free boat ${date}`] as Awaited<ReturnType<typeof findFreeBoats>>;
      expect(found.busy.find((c) => c.boatId === boatId)?.reason, date).toMatch(/^Busy /);
    }
  });

  it("opens none of B's or KOS's trips, leads or old deal links", async () => {
    signIn(w.a);
    await expectNothingOpens(w.bSide);
    await expectNothingOpens(w.kosSide);
  });

  it("finds none of B's or KOS's work by anything A could type", async () => {
    signIn(w.a);
    await expectNothingFound(w.bSide);
    await expectNothingFound(w.kosSide);
  });

  it("refuses B's client's and KOS's guest's email and phone, naming no one", async () => {
    signIn(w.a);
    const boatId = await boatOf(w);
    await expectContactsRefused(w.bSide, 50, boatId);
    await expectContactsRefused(w.kosSide, 51, boatId);
  });

  it("changes none of B's or KOS's trips, boats, leads or guests through A's own doors", async () => {
    signIn(w.a);
    const boatId = await boatOf(w);
    const mine = "Mine now";
    for (const them of [w.bSide, w.kosSide]) {
      const before = await rowsOf(them);
      const doors: [string, () => Promise<unknown>][] = [
        ...them.tripIds.flatMap((tripId): [string, () => Promise<unknown>][] => [
          [`Edit ${tripId}`, () => tripDoor.updateTripDetails({ tripId, staffNotes: mine })],
          [`Price ${tripId}`, () => tripDoor.priceTrip({ tripId, boats: [], addOns: [] })],
          [
            `Add a boat to ${tripId}`,
            () =>
              tripDoor.addTripBoat({
                tripId,
                boat: { boatId, ...tripWindow(60), guestCount: 2 },
              }),
          ],
          [`Send ${tripId}`, () => tripDoor.sendQuote({ tripId, email: true, sms: false })],
          [`Hold ${tripId} longer`, () => tripDoor.extendQuoteHold({ tripId, hours: 24 })],
          [
            `Balance link for ${tripId}`,
            () => tripDoor.sendBalanceLink({ tripId, email: true, sms: false }),
          ],
          [`Note on ${tripId}`, () => tripDoor.addTripNote({ tripId, content: mine })],
          [
            `Call logged on ${tripId}`,
            () => tripDoor.logTripContact({ tripId, method: "PHONE", summary: mine }),
          ],
        ]),
        ...them.tripBoatIds.flatMap((tripBoatId): [string, () => Promise<unknown>][] => [
          [`Swap ${tripBoatId}`, () => tripDoor.swapTripBoat({ tripBoatId, boatId })],
          [`Drop ${tripBoatId}`, () => tripDoor.dropTripBoat({ tripBoatId, reason: mine })],
        ]),
        ...them.leadIds.flatMap((inquiryId): [string, () => Promise<unknown>][] => [
          [
            `Reply to ${inquiryId}`,
            () => leadDoor.replyToLead({ inquiryId, how: "CALL", text: mine }),
          ],
          [`Note on ${inquiryId}`, () => leadDoor.addInquiryNote({ inquiryId, content: mine })],
          [`Close ${inquiryId}`, () => leadDoor.closeInquiry({ inquiryId, reason: "NO_ANSWER" })],
          [`Reopen ${inquiryId}`, () => leadDoor.reopenInquiry(inquiryId)],
          [
            `Build ${inquiryId}`,
            () =>
              leadDoor.convertInquiry({
                inquiryId,
                trip: { boats: [{ boatId, ...tripWindow(61), guestCount: 2 }], channel: "PHONE" },
              }),
          ],
        ]),
        ...them.customerIds.map((customerId): [string, () => Promise<unknown>] => [
          `Edit guest ${customerId}`,
          () => updateCustomer({ customerId, patch: { name: mine } }),
        ]),
      ];
      for (const [door, call] of doors) await expectNotFound(door, call(), them.secrets);
      expect(await rowsOf(them)).toEqual(before);
    }
  });

  it("refuses A the team's people doors: no one's page or Broker panel, and no adding, stopping or deleting", async () => {
    const theirs = [...w.bSide.secrets, ...w.kosSide.secrets];
    const captain = await makeCaptain();
    const [record] = await inTransaction((tx) =>
      tx
        .insert(brokers)
        .values({ name: `Coastline ${unique("agency")}`, defaultCommissionBps: 1000 })
        .returning({ id: brokers.id })
    );
    const added = `${unique("added")}@kos.test`;
    const brokersNow = () =>
      db
        .select({
          id: brokers.id,
          rate: brokers.defaultCommissionBps,
          zelle: brokers.zelleContact,
          active: brokers.isActive,
        })
        .from(brokers)
        .where(inArray(brokers.id, [w.a.brokerId, w.b.brokerId, record.id]))
        .orderBy(brokers.id);
    const before = await brokersNow();
    signIn(w.a);

    // Reads: nobody's person page (B's has the Broker panel), not even A's own; no team lists.
    const reads: [string, () => Promise<unknown>][] = [
      ...[w.b.userId, w.b.brokerId, w.bClient.customerId, w.kosGuest.customerId, w.a.userId].map(
        (id): [string, () => Promise<unknown>] => [`person page ${id}`, () => getPersonPage(id)]
      ),
      ["People, Brokers", () => listPeoplePage({ pill: "broker" })],
      ["Broker rates", () => getBrokerRates()],
      ["Commissions", () => getCommissionsBoard()],
      ["Crew trips", () => getMyCrewTrips()],
    ];
    // Writes: adding a broker, rates and Zelle (A's own too), the record doors, Stop, deletes.
    const writes: [string, () => Promise<unknown>][] = [
      [
        "Add person > Broker",
        () =>
          brokerDoor.addBroker({
            firstName: "Dana",
            lastName: "Reyes",
            email: added,
            phoneNumber: null,
            commissionPercent: "10",
          }),
      ],
      ["B's rate", () => brokerDoor.updateBrokerRecord(w.b.brokerId, { commissionPercent: "50" })],
      ["B's Zelle", () => brokerDoor.updateBrokerRecord(w.b.brokerId, { zelleContact: added })],
      [
        "A's own rate",
        () => brokerDoor.updateBrokerRecord(w.a.brokerId, { commissionPercent: "50" }),
      ],
      ["A's own Zelle", () => brokerDoor.updateBrokerRecord(w.a.brokerId, { zelleContact: added })],
      ["Deactivate a broker record", () => brokerDoor.setBrokerRecordActive(record.id, false)],
      ["Delete a broker record", () => brokerDoor.deleteBrokerRecord(record.id)],
      ["Stop being a captain", () => endJob({ userId: captain.userId, job: "captain" })],
      ["Delete B's client", () => deleteGuest({ customerId: w.bClient.customerId })],
      ["Delete KOS's guest", () => deleteGuest({ customerId: w.kosGuest.customerId })],
      ["Delete A's own client", () => deleteGuest({ customerId: w.aClient.customerId })],
      ["Delete B's login", () => deleteUser(w.b.userId)],
    ];
    for (const [door, call] of [...reads, ...writes]) await expectRefused(door, call(), theirs);

    // Nothing changed.
    expect(await brokersNow()).toEqual(before);
    expect(await db.select({ id: users.id }).from(users).where(eq(users.email, added))).toEqual([]);
    const [stillCaptain] = await db
      .select({ role: users.role, status: captainProfiles.status })
      .from(users)
      .innerJoin(captainProfiles, eq(captainProfiles.userId, users.id))
      .where(eq(users.id, captain.userId));
    expect(stillCaptain).toEqual({ role: "captain", status: "ACTIVE" });
    const guests = [w.aClient, w.bClient, w.kosGuest].map((g) => g.customerId);
    expect(
      await db.select({ id: customers.id }).from(customers).where(inArray(customers.id, guests))
    ).toHaveLength(3);
    expect(
      await db.select({ id: users.id }).from(users).where(eq(users.id, w.b.userId))
    ).toHaveLength(1);
  });

  it("shows an admin in the broker portal, a retired broker and a login with no record nothing of anyone's", async () => {
    const teamRecord = await makeBroker({ rateBps: 1000, isTeam: true });
    const retired = await makeBroker({ rateBps: 1000, isActive: false });
    const bare = await brokerLogin();
    const lenses: [string, { userId: string }, Role[]][] = [
      ["an admin with a team record", teamRecord, ["admin", "broker"]],
      ["a retired broker", retired, ["broker"]],
      ["a login with no record", bare, ["broker"]],
    ];
    for (const [who, login, roles] of lenses) {
      signIn(login, roles);
      const seen = await brokerPages({
        from: w.from,
        findDates: w.findDates.slice(0, 2),
        tripIds: [],
        leadIds: [],
        customerIds: [],
      });
      for (const them of [w.aSide, w.bSide, w.kosSide]) {
        expect(leaked(seen, them.secrets), who).toEqual([]);
      }
    }
  });

  it("emails A only about A's own work", async () => {
    const mine = await db.select().from(messages).where(ilike(messages.toAddress, w.a.email));
    // The team's lead and the website's for A's client, and the reply due on A's trip.
    expect(mine.map((m) => m.template)).toEqual(["team.alert", "team.alert", "team.alert"]);
    expect(leaked(mine, w.aSide.secrets)).toContain("A's guest's email");
    expectClean({ "A's alert rows": mine }, w.bSide.secrets);
    expectClean({ "A's alert rows": mine }, w.kosSide.secrets);
    const texts = w.delivered.filter((e) => mine.some((m) => m.id === e.idempotencyKey));
    expect(texts).toHaveLength(mine.length);
    expectClean({ "A's alert emails": texts }, w.bSide.secrets);
    expectClean({ "A's alert emails": texts }, w.kosSide.secrets);
  });
});

// ---------------------------------------------------------------------------
// A super admin moves A's client to B.
// ---------------------------------------------------------------------------

describe("A's client moved to B by a super admin", () => {
  it("leaves A the old trip and leads, and shows B nothing of them", async () => {
    const w = await world({ alerts: false });
    signIn(w.founder, FOUNDER);
    expect(await setClientBrokerAction(w.aClient.customerId, w.b.brokerId)).toMatchObject({
      success: true,
    });

    // A keeps their trip and leads: they list, open and earn as before. The client is B's now.
    signIn(w.a);
    const aLeadIds = [...new Set(w.aLeads.map((l) => l.inquiryId))];
    const list = await getPipeline({ search: w.aClient.name }, "broker");
    expect(list.rows.map((r) => r.id)).toEqual([w.aTrip.tripId]);
    expect(list.leads.map((l) => l.id).sort()).toEqual([...aLeadIds].sort());
    expect((await tripDoor.getTripPage(w.aTrip.tripId, "broker")).staff?.userId).toBe(w.a.userId);
    expect((await getMyEarnings())?.opensTripIds).toEqual([w.aTrip.tripId]);
    expect((await getMyClients()).clients).toEqual([]);
    const aPages = await brokerPages({
      from: w.from,
      findDates: [],
      tripIds: [w.aTrip.tripId],
      leadIds: aLeadIds,
      customerIds: [],
    });
    expectClean(aPages, w.bIdentity.secrets);

    // B has the client, with no trip of theirs yet, and nothing of A's.
    signIn(w.b);
    const clients = await getMyClients();
    expect(clients.clients.find((c) => c.customerId === w.aClient.customerId)).toMatchObject({
      trips: 0,
      trip: null,
    });
    const bPages = await brokerPages({
      from: w.from,
      findDates: w.findDates,
      tripIds: [w.bTrip.tripId],
      leadIds: [...new Set(w.bLeads.map((l) => l.inquiryId))],
      customerIds: [w.aClient.customerId],
    });
    expect(
      (bPages[`New trip for ${w.aClient.customerId}`] as { customer: unknown }).customer
    ).toMatchObject({
      id: w.aClient.customerId,
    });
    expectClean(bPages, w.aWork.secrets);
    const boatId = await boatOf(w);
    const items =
      (bPages.Calendar as Awaited<ReturnType<typeof getFleetCalendar>>).rows.find(
        (r) => r.boatId === boatId
      )?.items ?? [];
    expect(items.some((i) => i.tripId === w.aTrip.tripId)).toBe(false);
    await expectNothingOpens(w.aWork);
    await expectNothingFound(w.aWork);
    // The client's name finds the client in the guest box, and no trip or lead of A's.
    const box = await searchCustomersAction(w.aClient.name);
    expect(box.success && box.data.map((c) => c.id)).toEqual([w.aClient.customerId]);
    const found = await getPipeline({ search: w.aClient.name }, "broker");
    expect([...found.rows, ...found.leads]).toEqual([]);
    expect(await searchBroker(w.aClient.name)).toEqual([]);
  });

  it("leaves A's lead the team builds for B A's to read, naming no trip, and their other one unbuilt", async () => {
    const w = await world({ alerts: false });
    signIn(w.founder, FOUNDER);
    expect((await setClientBrokerAction(w.aClient.customerId, w.b.brokerId)).success).toBe(true);
    const [built, kept] = w.aLeads.map((l) => l.inquiryId);
    const aLeadIds = [...new Set(w.aLeads.map((l) => l.inquiryId))];
    const boatId = await boatOf(w);
    const day = (days: number) => tripWindow(days).startsAt.toISOString().slice(0, 10);

    // A can still read and answer a lead of theirs, but not build it: the guest is B's now.
    signIn(w.a);
    expect(await leadDoor.getInquiryPage(kept)).toMatchObject({ canEdit: true, canBuild: false });
    await expect(tripDoor.getComposerData({ inquiryId: kept }, "broker")).rejects.toThrow(
      NOT_YOUR_CLIENT
    );
    await expect(
      leadDoor.convertInquiry({
        inquiryId: kept,
        trip: { boats: [{ boatId, ...tripWindow(70), guestCount: 2 }], channel: "PHONE" },
      })
    ).rejects.toThrow(NOT_YOUR_CLIENT);
    expect(await tripOfLead(kept)).toBeNull();

    // A plain admin builds the other: it goes to B, the guest's broker now.
    signIn(w.admin, ["admin"]);
    const vm = await tripDoor.getComposerData({ inquiryId: built, boatId, date: day(71) });
    const made = await leadDoor.convertInquiry(saveTripInput(initialDraft(vm), built, SAVE));
    expect((await tripRow(made.tripId))?.staffUserId).toBe(w.b.userId);
    const bTrip = [
      word("B's new trip id", made.tripId),
      tripNumber(`B's ${formatTripRef(made.number)}`, made.number),
      ...(await tripBoatsOf(made.tripId)).map((tb) => word("B's new trip boat id", tb.id)),
      ...w.bIdentity.secrets,
    ];

    // A: the lead stays theirs, read only, and nothing names the trip or B.
    signIn(w.a);
    const lead = await leadDoor.getInquiryPage(built);
    expect(lead).toMatchObject({
      status: "CONVERTED",
      convertedTripId: null,
      canEdit: false,
      canBuild: false,
    });
    expect(lead.timeline.map((i) => i.summary)).toContain("Became a trip the KOS team handles");
    expect(lead.timeline.map((i) => i.type)).not.toContain("trip.created");
    await expect(tripDoor.getComposerData({ inquiryId: built }, "broker")).rejects.toThrow(
      LEAD_BECAME_TEAMS
    );
    expect(await tripDoor.resolveLegacyAdminLink(built, "broker")).toBe(
      `/brokers/trips/leads/${built}`
    );
    const search = await searchBroker(w.aClient.name);
    expect(search.map((h) => h.url)).toContain(`/brokers/trips/leads/${built}`);
    const aPages = await brokerPages({
      from: w.from,
      findDates: [],
      tripIds: [w.aTrip.tripId],
      leadIds: aLeadIds,
      customerIds: [],
    });
    expectClean({ ...aPages, search }, bTrip);
    await expectNotFound("B's new trip", tripDoor.getTripPage(made.tripId, "broker"), bTrip);

    // B: the trip is theirs, and holds nothing of A or A's leads.
    signIn(w.b);
    const theirs = await tripDoor.getTripPage(made.tripId, "broker");
    expect(theirs.staff?.userId).toBe(w.b.userId);
    const aLeads = [...w.aIdentity.secrets, ...aLeadIds.map((id) => word("A's lead id", id))];
    expectClean({ "B's trip page": theirs }, aLeads);
    await expectNotFound("A's lead", leadDoor.getInquiryPage(built), aLeads);
  });

  it("moves A's trip and lead to B only by a super admin, and then shows each side their own", async () => {
    const w = await world({ alerts: false });
    signIn(w.founder, FOUNDER);
    expect((await setClientBrokerAction(w.aClient.customerId, w.b.brokerId)).success).toBe(true);
    const moved = w.aLeads[0].inquiryId;
    const stay = [...new Set(w.aLeads.slice(1).map((l) => l.inquiryId))];
    // A plain admin can't move a broker's trip; a super admin can.
    signIn(w.admin, ["admin"]);
    await expect(assignTripFromBoard(w.aTrip.tripId, w.b.userId)).rejects.toThrow(
      "Only a super admin can move a trip or lead to or from a broker."
    );
    signIn(w.founder, FOUNDER);
    await assignTripFromBoard(w.aTrip.tripId, w.b.userId);
    await leadDoor.assignInquiry(moved, w.b.userId);
    expect((await tripRow(w.aTrip.tripId))?.staffUserId).toBe(w.b.userId);

    // A: the trip and the lead are gone, Earnings doesn't open the trip, and nothing of B shows.
    signIn(w.a);
    await expectNotFound("A's old trip", tripDoor.getTripPage(w.aTrip.tripId, "broker"), []);
    await expectNotFound("A's old lead", leadDoor.getInquiryPage(moved), []);
    expect((await getMyEarnings())?.opensTripIds).toEqual([]);
    const aPages = await brokerPages({
      from: w.from,
      findDates: [],
      tripIds: [],
      leadIds: stay,
      customerIds: [],
    });
    expectClean(aPages, w.bIdentity.secrets);
    expectClean(aPages, [word("A's old lead id", moved)]);

    // B: they open both and earn on the trip; nothing of A's shows.
    signIn(w.b);
    const page = await tripDoor.getTripPage(w.aTrip.tripId, "broker");
    expect(page.staff?.userId).toBe(w.b.userId);
    expect((await getMyEarnings())?.opensTripIds).toContain(w.aTrip.tripId);
    const bPages = await brokerPages({
      from: w.from,
      findDates: [],
      tripIds: [w.aTrip.tripId],
      leadIds: [moved],
      customerIds: [w.aClient.customerId],
    });
    expectClean(bPages, w.aIdentity.secrets);
    await expectNotFound("A's other lead", leadDoor.getInquiryPage(stay[0]), w.aIdentity.secrets);
  });
});
