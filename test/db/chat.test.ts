import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { boats, chatConversations, chatMessages, customers, trips, users } from "@/database/schema";
import { claimChatNudge, markChatRead, sendChatMessage } from "@/features/chat/use-cases";
import { chatNudges } from "@/features/jobs/jobs/chat-nudges";
import { correctPayment } from "@/features/payments/use-cases/correct-payment";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { addTripNote } from "@/features/trips/use-cases/add-trip-note";
import { assignCaptain } from "@/features/trips/use-cases/assign-captain";
import { cancelTrip } from "@/features/trips/use-cases/cancel-trip";
import { priceTrip } from "@/features/trips/use-cases/price-trip";
import { updateTripDetails } from "@/features/trips/use-cases/update-trip-details";
import { formatBoatWhen } from "@/features/trips/trip-presentation";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { cronActor, type GuestActor, type StaffActor } from "@/shared/lib/auth/actor";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  assignToBroker,
  makeBoat,
  makeBroker,
  makeCaptain,
  makeGuest,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  payInFull,
  sessionOf,
  tripBoatsOf,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

/**
 * Messages on a trip (features/chat, ARCHITECTURE 7.1), through its doors as
 * a signed-in person reaches them (the session is a stand-in, everything
 * below it is real), the trip writes that post updates, and the nudge job.
 * - The one rule: the trip's guest on their own trip only (another guest's
 *   is not found), an admin on any trip, a broker on the trips assigned to
 *   them only; the team's side is the team's.
 * - Updates post from the trip's own writes, in their transaction: a quote,
 *   a captain, a payment (and one taken back), the booking confirmed, a new
 *   time, a cancel; a note and the other internal events post nothing, nor
 *   does a write where the team unticked Tell the guest.
 * - The guest has their own read mark; the team shares one.
 * - The nudge job, on a fixed clock, emails a side once a line has waited
 *   10 minutes unread, not again within the hour, and not when it was read;
 *   each email is claimed once, so overlapping runs never both send.
 * - The live queries really seal (the Drizzle adapter checks their shape),
 *   with a made-up Realtime secret: sealing is local. Renewals and the poll
 *   check the session and the rule again.
 */

const request = vi.hoisted(() => ({ user: null as SessionUser | null, realtime: true }));

vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  const me = () => {
    if (!request.user) throw new Denied("Not authenticated", 401);
    return request.user;
  };
  return {
    assertSignedIn: async () => me(),
    assertCan: async (asked: Parameters<typeof rolesCan>[1]) => {
      const user = me();
      if (!rolesCan(user.roles, asked)) throw new Denied();
      return user;
    },
  };
});

// Realtime with a made-up secret ("nrt_live_1" and 32 bytes): sealing is local
// encryption, so the doors seal for real without a Realtime branch. Turned off,
// the doors return the rows only, as on a branch without Realtime.
vi.mock("@/shared/lib/realtime", async () => {
  const { createRealtime } = await import("@neon/realtime/server");
  const { drizzleAdapter } = await import("@neon/realtime-drizzle");
  const { randomBytes: bytes } = await import("node:crypto");
  const realtime = {
    url: "wss://realtime.kos.test",
    server: createRealtime({
      secret: `nrt_live_1${bytes(32).toString("base64url")}`,
      db: "neondb",
      adapter: drizzleAdapter(),
    }),
  };
  return { getRealtime: () => (request.realtime ? realtime : null) };
});

const chat = await import("@/features/chat/chat.data");

const TEAM_ONLY = "Only the KOS team can do that.";
const READ_ONLY = "You can read these messages, not write here.";
const MINUTE = 60_000;
const NY = "America/New_York";
const QUOTE_LINE = "Quote sent: $1,039.90";

interface Person {
  session: SessionUser;
  userId: string;
  email: string;
}
type Staff = Person & { actor: StaffActor };
type Guest = Person & { actor: GuestActor };

function signIn(person: Person | null) {
  request.user = person?.session ?? null;
}

async function staffMember(roles: Role[] = ["admin"]): Promise<Staff> {
  const made = await makeStaff(roles);
  return { ...made, session: sessionOf(made.userId, roles) };
}

/** A guest's own login, with a first name. */
async function guestLogin(): Promise<Guest> {
  const made = await makeGuest();
  return { ...made, session: sessionOf(made.userId, ["customer"]) };
}

let admin: Staff;
let otherAdmin: Staff;

/**
 * A quoted trip on a boat of its own (so trips never clash), made by `by`
 * (an admin, so it's theirs), its guest signed up as their own login. The
 * quote posts the first line: "Quote sent".
 */
async function tripWithGuest(by: Staff = admin) {
  const { boatId } = await makeBoat();
  const made = await makeQuotedTrip(by.actor, boatId);
  const guest = await guestLogin();
  const { customerId } = (await tripRow(made.tripId))!;
  await inTransaction((tx) =>
    tx.update(customers).set({ userId: guest.userId }).where(eq(customers.id, customerId))
  );
  return { ...made, boatId, customerId, ref: formatTripRef(made.number), guest };
}

async function denied(work: Promise<unknown>, status: number, message?: string) {
  const error = await work.then(
    () => null,
    (e: unknown) => e
  );
  expect(error).toBeInstanceOf(AccessDenied);
  expect((error as AccessDenied).status).toBe(status);
  if (message) expect((error as AccessDenied).message).toBe(message);
}

/** Sends as whoever is signed in. */
function send(tripId: string, side: "guest" | "team", body: string, messageId = randomUUID()) {
  return chat.sendMessage({ tripId, side, messageId, body });
}

/** The trip's lines as stored, oldest first. */
async function linesOf(tripId: string) {
  return db
    .select({
      sender: chatMessages.sender,
      body: chatMessages.body,
      author: chatMessages.author_user_id,
    })
    .from(chatMessages)
    .innerJoin(chatConversations, eq(chatConversations.id, chatMessages.conversation_id))
    .where(eq(chatConversations.trip_id, tripId))
    .orderBy(asc(chatMessages.created_at), asc(chatMessages.id));
}

async function updatesOf(tripId: string): Promise<string[]> {
  return (await linesOf(tripId)).filter((l) => l.sender === "UPDATE").map((l) => l.body);
}

async function conversationOf(tripId: string) {
  const [row] = await db
    .select()
    .from(chatConversations)
    .where(eq(chatConversations.trip_id, tripId));
  return row ?? null;
}

/** Nudge emails sent so far for one side of the trip's conversation. */
async function nudgesOf(tripId: string, side: "guest" | "team") {
  const conversation = await conversationOf(tripId);
  return messagesKeyed(`chat_nudge:${conversation!.id}:${side}:`);
}

/** The signed-in person's unread count on a trip, from this inbox (0 when it isn't listed). */
async function unreadIn(inbox: "guest" | "team" | "assigned", tripId: string): Promise<number> {
  const { rows } = await chat.getInbox(inbox);
  return rows.find((r) => r.trip_id === tripId)?.unread ?? 0;
}

const savedAlertEmail = process.env.ADMIN_ALERT_EMAIL;
afterAll(() => {
  if (savedAlertEmail === undefined) delete process.env.ADMIN_ALERT_EMAIL;
  else process.env.ADMIN_ALERT_EMAIL = savedAlertEmail;
});

beforeAll(async () => {
  admin = await staffMember();
  otherAdmin = await staffMember(["admin", "superadmin"]);
});

describe("a trip's guest", () => {
  it("reads and writes their own trip's messages, the updates among them", async () => {
    const trip = await tripWithGuest();
    signIn(trip.guest);
    const thread = await chat.getThread(trip.tripId, "guest");
    expect(thread.rows.map((m) => [m.sender, m.body])).toEqual([["UPDATE", QUOTE_LINE]]);
    expect(thread).toMatchObject({ side: "guest", timezone: NY, readMark: null });

    const sent = await send(trip.tripId, "guest", "  Can we bring a cake?  ");
    expect(sent.txid).toMatch(/^\d+$/);
    const after = await chat.getThread(trip.tripId, "guest");
    expect(after.rows[0]).toMatchObject({
      sender: "GUEST",
      body: "Can we bring a cake?",
      author_user_id: trip.guest.userId,
    });
    expect(after.rows[0].author_name).toMatch(/^Guest /);
    expect(after.rows[0].created_at).toBeInstanceOf(Date);
    // Writing marks it read for the guest: the quote isn't unread any more.
    expect(after.readMark).toBeInstanceOf(Date);
    expect(await unreadIn("guest", trip.tripId)).toBe(0);

    // Their Messages row: the trip's stage, its boat's photo, and that they wrote last.
    const photo = "https://ik.imagekit.io/kos/chat-test-boat.jpg";
    await inTransaction((tx) =>
      tx.update(boats).set({ mainImage: photo }).where(eq(boats.id, trip.boatId))
    );
    expect((await chat.getInbox("guest")).rows).toEqual([
      expect.objectContaining({
        trip_id: trip.tripId,
        stage: "QUOTED",
        main_image: photo,
        last_body: "Can we bring a cake?",
        last_sender: "GUEST",
        last_writer: "GUEST",
      }),
    ]);
  });

  it("never reaches another guest's trip (not found), nor the team's side", async () => {
    const mine = await tripWithGuest();
    const theirs = await tripWithGuest();
    signIn(mine.guest);
    await denied(chat.getThread(theirs.tripId, "guest"), 404);
    await denied(send(theirs.tripId, "guest", "Hello?"), 404);
    await denied(chat.markRead({ tripId: theirs.tripId, side: "guest" }), 404);
    expect((await chat.getInbox("guest")).rows.map((r) => r.trip_id)).toEqual([mine.tripId]);
    for (const tripId of [mine.tripId, theirs.tripId]) {
      await denied(chat.getThread(tripId, "team"), 403, TEAM_ONLY);
      await denied(send(tripId, "team", "As the team"), 403, TEAM_ONLY);
    }
    await denied(chat.getInbox("team"), 403, TEAM_ONLY);
    await denied(chat.getInbox("assigned"), 403, TEAM_ONLY);
    expect(await linesOf(theirs.tripId)).toHaveLength(1);

    signIn(null);
    await denied(chat.getThread(mine.tripId, "guest"), 401);
    signIn(mine.guest);
    await denied(chat.getThread(randomUUID(), "guest"), 404);
    await denied(chat.getThread("not-an-id", "guest"), 404);
  });

  it("can't send an empty or over-long message, and a replayed send is saved once", async () => {
    const trip = await tripWithGuest();
    signIn(trip.guest);
    await expect(send(trip.tripId, "guest", " \n ")).rejects.toBeInstanceOf(InvalidFields);
    await expect(send(trip.tripId, "guest", "a".repeat(4001))).rejects.toBeInstanceOf(
      InvalidFields
    );
    const id = randomUUID();
    expect((await send(trip.tripId, "guest", "Once only", id)).txid).not.toBeNull();
    expect((await send(trip.tripId, "guest", "Once only", id)).txid).toBeNull();
    expect(await db.select().from(chatMessages).where(eq(chatMessages.id, id))).toHaveLength(1);
  });
});

describe("the team", () => {
  it("an admin reads and writes any trip, and starts its conversation", async () => {
    // Not quoted yet: no line, so no conversation, until the team writes.
    const { boatId } = await makeBoat();
    const made = await runUseCase(
      createTrip,
      {
        customer: {
          name: "No Login Guest",
          email: `${unique("lead")}@guests.test`,
          source: "staff",
        },
        boats: [{ boatId, ...tripWindow(30), guestCount: 4 }],
        source: "PHONE",
      },
      admin.actor
    );
    signIn(otherAdmin);
    expect((await chat.getThread(made.tripId, "team")).rows).toEqual([]);
    expect(await conversationOf(made.tripId)).toBeNull();
    // The guest has no login: the team can still write.
    await send(made.tripId, "team", "Hi, it's the KOS team. Saturday works.");
    const thread = await chat.getThread(made.tripId, "team");
    expect(thread.guestName).toBe("No Login Guest");
    expect(thread.rows[0]).toMatchObject({ sender: "TEAM", author_user_id: otherAdmin.userId });
    expect(thread.rows[0].author_name).toMatch(/^Staff /);
    expect(await conversationOf(made.tripId)).not.toBeNull();
    // The team's Messages lists it now someone has written.
    expect((await chat.getInbox("team")).rows.map((r) => r.trip_id)).toContain(made.tripId);
  });

  it("a broker reads and writes their own client's trip only", async () => {
    const broker = await makeBroker();
    const brokerPerson: Person = { ...broker, session: sessionOf(broker.userId, ["broker"]) };
    const theirs = await tripWithGuest();
    await assignToBroker(theirs.tripId, broker.brokerId);
    const kos = await tripWithGuest();

    signIn(theirs.guest);
    await send(theirs.tripId, "guest", "Is fuel included?");
    signIn(kos.guest);
    await send(kos.tripId, "guest", "Can we leave at 9?");

    signIn(brokerPerson);
    expect((await chat.getThread(theirs.tripId, "team")).rows[0].body).toBe("Is fuel included?");
    await send(theirs.tripId, "team", "Yes, fuel is included.");
    expect((await chat.getInbox("assigned")).rows.map((r) => r.trip_id)).toEqual([theirs.tripId]);
    await denied(chat.getThread(kos.tripId, "team"), 404);
    await denied(send(kos.tripId, "team", "Hello"), 404);
    await denied(chat.markRead({ tripId: kos.tripId, side: "team" }), 404);
    await denied(chat.getInbox("team"), 403, TEAM_ONLY);
    // Nor as a guest: it isn't their trip.
    await denied(chat.getThread(theirs.tripId, "guest"), 404);

    // The guest reads the broker's answer.
    signIn(theirs.guest);
    const thread = await chat.getThread(theirs.tripId, "guest");
    expect(thread.rows[0]).toMatchObject({ sender: "TEAM", author_user_id: broker.userId });
  });

  it("never shows a broker another broker's messages, once a trip moves between them", async () => {
    const first = await makeBroker();
    const second = await makeBroker();
    const asBroker = (b: typeof first): Person => ({
      ...b,
      session: sessionOf(b.userId, ["broker"]),
    });
    const trip = await tripWithGuest();
    await assignToBroker(trip.tripId, first.brokerId);
    signIn(trip.guest);
    await send(trip.tripId, "guest", "Thanks for the quote!");
    signIn(asBroker(first));
    await send(trip.tripId, "team", `Hi, it's ${first.name}, call me on ${first.email}.`);

    // Another of theirs only the first broker wrote on.
    const quiet = await tripWithGuest();
    await assignToBroker(quiet.tripId, first.brokerId);
    await send(quiet.tripId, "team", `Just checking in, ${first.name}.`);

    // A super admin gives the clients and the trips to the second broker.
    await assignToBroker(trip.tripId, second.brokerId);
    await assignToBroker(quiet.tripId, second.brokerId);
    signIn(asBroker(first));
    await denied(chat.getThread(trip.tripId, "team"), 404);
    signIn(asBroker(second));
    const thread = await chat.getThread(trip.tripId, "team");
    expect(thread.rows.map((m) => m.body)).toEqual(["Thanks for the quote!", QUOTE_LINE]);
    // Their Messages: the guest's line and its time, and no trip only the first broker wrote on.
    const { rows } = await chat.getInbox("assigned");
    expect(rows.map((r) => r.trip_id)).toEqual([trip.tripId]);
    expect(rows[0]).toMatchObject({
      last_body: "Thanks for the quote!",
      last_sender: "GUEST",
      last_writer: "GUEST",
      last_message_at: thread.rows[0].created_at,
    });
    expect(JSON.stringify([thread, rows])).not.toMatch(
      new RegExp(`${first.name}|${first.email}|${first.userId}`)
    );

    // The admins and the guest still read it all.
    for (const [who, side] of [
      [admin, "team"],
      [trip.guest, "guest"],
    ] as const) {
      signIn(who);
      expect((await chat.getThread(trip.tripId, side)).rows[0].author_user_id).toBe(first.userId);
    }
  });

  it("awaits a reply while the guest's message is the newest, an update after it aside", async () => {
    const trip = await tripWithGuest();
    signIn(trip.guest);
    await send(trip.tripId, "guest", "Can we move to 2pm?");
    // The payment posts its update after the question: nobody has answered it.
    await payInFull(admin.actor, trip.tripId);
    signIn(admin);
    const rowOf = async () =>
      (await chat.getInbox("team")).rows.find((r) => r.trip_id === trip.tripId);
    expect(await rowOf()).toMatchObject({
      last_body: "Payment received: $1,039.90",
      last_sender: "UPDATE",
      last_writer: "GUEST",
    });
    await send(trip.tripId, "team", "Yes, 2pm works.");
    expect(await rowOf()).toMatchObject({ last_sender: "TEAM", last_writer: "TEAM" });
  });

  it("shares one read mark: anyone on the team opening or answering clears it for all", async () => {
    const broker = await makeBroker();
    const brokerPerson: Person = { ...broker, session: sessionOf(broker.userId, ["broker"]) };
    const trip = await tripWithGuest();
    await assignToBroker(trip.tripId, broker.brokerId);

    signIn(trip.guest);
    await send(trip.tripId, "guest", "Two questions.");
    await send(trip.tripId, "guest", "First: can we bring a cake?");
    for (const [who, inbox] of [
      [admin, "team"],
      [otherAdmin, "team"],
      [brokerPerson, "assigned"],
    ] as const) {
      signIn(who);
      expect(await unreadIn(inbox, trip.tripId)).toBe(2);
    }
    // The broker's frame counts the same (their one trip).
    expect((await chat.getChatRoot("assigned")).unread?.rows).toEqual([{ unread: 2 }]);

    // One admin opens it: read for the whole team.
    signIn(admin);
    await chat.markRead({ tripId: trip.tripId, side: "team" });
    signIn(otherAdmin);
    expect(await unreadIn("team", trip.tripId)).toBe(0);
    signIn(brokerPerson);
    expect(await unreadIn("assigned", trip.tripId)).toBe(0);
    expect((await chat.getChatRoot("assigned")).unread?.rows).toEqual([{ unread: 0 }]);

    // The guest writes again; the broker answers, which clears it for everyone too.
    signIn(trip.guest);
    await send(trip.tripId, "guest", "Second: is there a cooler?");
    signIn(admin);
    expect(await unreadIn("team", trip.tripId)).toBe(1);
    signIn(brokerPerson);
    await send(trip.tripId, "team", "Yes to both.");
    signIn(admin);
    expect(await unreadIn("team", trip.tripId)).toBe(0);

    // For the guest, the team's message is unread (the quote they read when they wrote).
    signIn(trip.guest);
    expect(await unreadIn("guest", trip.tripId)).toBe(1);
    const guestThread = await chat.getThread(trip.tripId, "guest");
    await chat.markRead({ tripId: trip.tripId, side: "guest" });
    expect(await unreadIn("guest", trip.tripId)).toBe(0);
    expect((await chat.getThread(trip.tripId, "guest")).readMark!.getTime()).toBeGreaterThan(
      guestThread.readMark!.getTime()
    );
    // The guest reading it leaves the team's mark alone, and marking twice changes nothing.
    signIn(admin);
    await chat.markRead({ tripId: trip.tripId, side: "team" });
    await chat.markRead({ tripId: trip.tripId, side: "team" });
    expect(await unreadIn("team", trip.tripId)).toBe(0);
  });

  it("lets Finance read every trip's team side, but never write there or mark it read; Operations write", async () => {
    const finance = await staffMember(["finance"]);
    const ops = await staffMember(["ops"]);
    const trip = await tripWithGuest();
    signIn(trip.guest);
    await send(trip.tripId, "guest", "Can we bring a cake?");

    signIn(finance);
    const thread = await chat.getThread(trip.tripId, "team");
    expect(thread.rows[0].body).toBe("Can we bring a cake?");
    expect(thread.writes).toBe(false);
    expect(await unreadIn("team", trip.tripId)).toBe(1);
    // They're the KOS team: told they only read it, not that it's the team's.
    await denied(send(trip.tripId, "team", "Finance here."), 403, READ_ONLY);
    await denied(chat.markRead({ tripId: trip.tripId, side: "team" }), 403, READ_ONLY);
    // Still unread for everyone on the team, and nothing written.
    signIn(admin);
    expect(await unreadIn("team", trip.tripId)).toBe(1);
    expect((await linesOf(trip.tripId)).map((l) => l.body)).not.toContain("Finance here.");

    signIn(ops);
    expect((await chat.getThread(trip.tripId, "team")).writes).toBe(true);
    await send(trip.tripId, "team", "Yes, bring the cake.");
    signIn(admin);
    expect(await unreadIn("team", trip.tripId)).toBe(0);
    expect((await chat.getThread(trip.tripId, "team")).writes).toBe(true);
  });

  it("counts updates as unread for the guest only, and lists a trip with updates alone for the guest only", async () => {
    const trip = await tripWithGuest();
    signIn(trip.guest);
    expect(await unreadIn("guest", trip.tripId)).toBe(1);
    // Nobody has written: the quote's update is the last line, and there's no writer.
    expect((await chat.getInbox("guest")).rows[0]).toMatchObject({
      last_sender: "UPDATE",
      last_writer: null,
    });
    expect((await chat.getChatRoot("guest")).unread?.rows).toEqual([{ unread: 1 }]);
    signIn(admin);
    expect((await chat.getInbox("team")).rows.map((r) => r.trip_id)).not.toContain(trip.tripId);
    // Nothing to mark before the first line, either.
    const { boatId } = await makeBoat();
    const bare = await runUseCase(
      createTrip,
      {
        customer: { name: "Quiet Guest", email: `${unique("quiet")}@guests.test`, source: "staff" },
        boats: [{ boatId, ...tripWindow(31), guestCount: 2 }],
        source: "PHONE",
      },
      admin.actor
    );
    await chat.markRead({ tripId: bare.tripId, side: "team" });
    expect(await conversationOf(bare.tripId)).toBeNull();
  });
});

describe("update lines", () => {
  it("post from the trip's own writes, in order; internal ones post nothing", async () => {
    const trip = await tripWithGuest();
    const [tripBoat] = await tripBoatsOf(trip.tripId);
    const captain = await makeCaptain();
    await inTransaction((tx) =>
      tx.update(users).set({ firstName: "Mike" }).where(eq(users.id, captain.userId))
    );

    await runUseCase(
      assignCaptain,
      { tripBoatId: tripBoat.id, captainUserId: captain.userId },
      admin.actor
    );
    // The same captain at another cost, then a note: nothing for the guest.
    await runUseCase(
      assignCaptain,
      { tripBoatId: tripBoat.id, captainUserId: captain.userId, costCents: 30_000 },
      admin.actor
    );
    await runUseCase(
      addTripNote,
      { tripId: trip.tripId, content: "VIP, owner's friend" },
      admin.actor
    );
    await payInFull(admin.actor, trip.tripId);
    const moved = tripWindow(32);
    await runUseCase(
      updateTripDetails,
      { tripId: trip.tripId, boats: [{ tripBoatId: tripBoat.id, ...moved }], staffNotes: "Moved" },
      admin.actor
    );
    await runUseCase(
      cancelTrip,
      { tripId: trip.tripId, reason: "WEATHER", notifyGuest: true, notifyOwners: false },
      admin.actor
    );

    expect(await updatesOf(trip.tripId)).toEqual([
      QUOTE_LINE,
      "Your captain: Mike",
      "Payment received: $1,039.90",
      "Booking confirmed",
      `New time: ${formatBoatWhen(moved.startsAt, moved.endsAt, NY, { zone: true, tight: true })}`,
      "Trip cancelled",
    ]);
    // Updates have no writer, and nothing internal reached the thread.
    const lines = await linesOf(trip.tripId);
    expect(lines.every((l) => l.sender === "UPDATE" && l.author === null)).toBe(true);
    expect(lines.map((l) => l.body).join(" ")).not.toMatch(/VIP|Moved|30,000|\$300/);
  });

  it("take back a payment recorded by mistake", async () => {
    const trip = await tripWithGuest();
    const { paymentId } = await payInFull(admin.actor, trip.tripId);
    await runUseCase(
      correctPayment,
      { paymentId, reason: "Recorded on the wrong trip", idempotencyKey: unique("fix") },
      admin.actor
    );
    expect(await updatesOf(trip.tripId)).toEqual([
      QUOTE_LINE,
      "Payment received: $1,039.90",
      "Payment removed: $1,039.90 (recorded by mistake)",
    ]);
  });

  it("post nothing where the team unticked Tell the guest, so no email follows", async () => {
    const trip = await tripWithGuest();
    const [tripBoat] = await tripBoatsOf(trip.tripId);
    await payInFull(admin.actor, trip.tripId);
    const reprice = (charterUnitCents: number, notifyGuest: boolean) =>
      runUseCase(
        priceTrip,
        {
          tripId: trip.tripId,
          boats: [{ tripBoatId: tripBoat.id, charterUnitCents }],
          addOns: [],
          notifyGuest,
        },
        admin.actor
      );
    // Ticked, a booked trip's new price posts.
    await reprice(150_000, true);
    const told = await updatesOf(trip.tripId);
    expect(told.at(-1)).toMatch(/^New price: \$/);
    await runUseCase(markChatRead, { tripId: trip.tripId, side: "guest" }, trip.guest.actor);

    // Unticked, neither a new price nor the cancel does.
    await reprice(160_000, false);
    await runUseCase(
      cancelTrip,
      { tripId: trip.tripId, reason: "WEATHER", notifyGuest: false, notifyOwners: false },
      admin.actor
    );
    expect(await updatesOf(trip.tripId)).toEqual(told);
    await chatNudges(new Date(Date.now() + 11 * MINUTE));
    expect(await nudgesOf(trip.tripId, "guest")).toHaveLength(0);
  });

  it("are written with the trip's write, or not at all", async () => {
    const trip = await tripWithGuest();
    const captain = await makeCaptain();
    const [tripBoat] = await tripBoatsOf(trip.tripId);
    // A captain assignment that fails (no such captain) leaves no line behind.
    await expect(
      runUseCase(
        assignCaptain,
        { tripBoatId: tripBoat.id, captainUserId: randomUUID() },
        admin.actor
      )
    ).rejects.toThrow();
    expect(await updatesOf(trip.tripId)).toEqual([QUOTE_LINE]);
    await runUseCase(
      assignCaptain,
      { tripBoatId: tripBoat.id, captainUserId: captain.userId },
      admin.actor
    );
    expect(await updatesOf(trip.tripId)).toEqual([QUOTE_LINE, "Your captain: Captain"]);
  });
});

describe("the nudge emails", () => {
  it("email the guest once a line waits 10 minutes, not again within the hour", async () => {
    // The clock starts before the trip, so its quote line is never the older one.
    const t0 = new Date();
    const trip = await tripWithGuest();
    const at = (minutes: number) => new Date(t0.getTime() + minutes * MINUTE);
    const fromTeam = (minutes: number, body: string) =>
      runUseCase(
        sendChatMessage,
        { tripId: trip.tripId, side: "team", messageId: randomUUID(), body },
        admin.actor,
        { now: at(minutes) }
      );

    await fromTeam(0, "Your boat is ready for Saturday.");
    await chatNudges(at(9));
    expect(await nudgesOf(trip.tripId, "guest")).toHaveLength(0);

    await chatNudges(at(10));
    const [first] = await nudgesOf(trip.tripId, "guest");
    expect(first).toMatchObject({
      template: "guest.new_message",
      toAddress: trip.customerEmail,
      subject: `You have a new message about your trip ${trip.ref}`,
    });
    expect((first.data as { payload: { url: string } }).payload.url).toMatch(
      new RegExp(`/profile/messages/${trip.tripId}$`)
    );

    // Nothing new: nothing more.
    await chatNudges(at(12));
    expect(await nudgesOf(trip.tripId, "guest")).toHaveLength(1);
    // Something new, but they were emailed within the hour.
    await fromTeam(20, "One more thing: bring sunscreen.");
    await chatNudges(at(31));
    await chatNudges(at(69));
    expect(await nudgesOf(trip.tripId, "guest")).toHaveLength(1);
    // An hour after the last one, it goes.
    await chatNudges(at(70));
    expect(await nudgesOf(trip.tripId, "guest")).toHaveLength(2);
  });

  it("send nothing when the line was read in time", async () => {
    const t0 = new Date();
    const trip = await tripWithGuest();
    const at = (minutes: number) => new Date(t0.getTime() + minutes * MINUTE);
    await runUseCase(
      sendChatMessage,
      { tripId: trip.tripId, side: "team", messageId: randomUUID(), body: "See you Saturday." },
      admin.actor,
      { now: at(0) }
    );
    await runUseCase(markChatRead, { tripId: trip.tripId, side: "guest" }, trip.guest.actor, {
      now: at(5),
    });
    await chatNudges(at(15));
    await chatNudges(at(90));
    expect(await nudgesOf(trip.tripId, "guest")).toHaveLength(0);
  });

  it("are claimed once per side and hour, so overlapping runs never both send", async () => {
    const trip = await tripWithGuest();
    const conversation = await conversationOf(trip.tripId);
    const t0 = new Date();
    const claim = (side: "guest" | "team", minutes: number) =>
      runUseCase(
        claimChatNudge,
        { conversationId: conversation!.id, side },
        cronActor("chat-nudges"),
        { now: new Date(t0.getTime() + minutes * MINUTE) }
      );
    expect(await claim("guest", 0)).toEqual({ claimed: true });
    // A second run that read the same candidates before the first claimed it.
    expect(await claim("guest", 0)).toEqual({ claimed: false });
    expect(await claim("guest", 59)).toEqual({ claimed: false });
    // The team's side is its own.
    expect(await claim("team", 0)).toEqual({ claimed: true });
    expect(await claim("guest", 60)).toEqual({ claimed: true });
  });

  it("email the team at the trip's assignee, else the team alert address", async () => {
    process.env.ADMIN_ALERT_EMAIL = "chat-alerts@kos.test";
    const t0 = new Date();
    const assigned = await tripWithGuest();
    const unassigned = await tripWithGuest();
    await inTransaction((tx) =>
      tx.update(trips).set({ staffUserId: null }).where(eq(trips.id, unassigned.tripId))
    );
    for (const trip of [assigned, unassigned]) {
      await runUseCase(
        sendChatMessage,
        { tripId: trip.tripId, side: "guest", messageId: randomUUID(), body: "Quick question" },
        trip.guest.actor,
        { now: t0 }
      );
    }
    await chatNudges(new Date(t0.getTime() + 10 * MINUTE));

    const [toAssignee] = await nudgesOf(assigned.tripId, "team");
    expect(toAssignee).toMatchObject({
      template: "team.alert",
      toAddress: admin.email,
      subject: `New message about ${assigned.ref}`,
    });
    expect((toAssignee.data as { payload: { link: string } }).payload.link).toMatch(
      new RegExp(`/admin/trips/${assigned.tripId}#messages$`)
    );
    const toTeam = await nudgesOf(unassigned.tripId, "team");
    expect(toTeam.map((m) => m.toAddress)).toEqual(["chat-alerts@kos.test"]);
    // The guest wrote it: nothing waits for them.
    expect(await nudgesOf(assigned.tripId, "guest")).toHaveLength(0);
  });
});

describe("live queries", () => {
  it("seal for the person reading, where Realtime is on, and not where it's off", async () => {
    const trip = await tripWithGuest();
    signIn(trip.guest);
    const thread = await chat.getThread(trip.tripId, "guest");
    expect(thread).toMatchObject({
      feed: { kind: "thread", tripId: trip.tripId, side: "guest" },
      userId: trip.guest.userId,
    });
    expect(thread.live?.capability).toEqual(expect.any(String));
    const inbox = await chat.getInbox("guest");
    expect(inbox.feed).toEqual({ kind: "inbox", inbox: "guest" });
    expect(inbox.live?.capability).toEqual(expect.any(String));
    const root = await chat.getChatRoot("guest");
    expect(root.realtimeUrl).toBe("wss://realtime.kos.test");
    expect(root.unread).toMatchObject({
      feed: { kind: "unread", inbox: "guest" },
      rows: [{ unread: 1 }],
      live: { capability: expect.any(String) },
    });

    signIn(admin);
    expect((await chat.getInbox("team")).feed).toEqual({ kind: "inbox", inbox: "team" });
    expect((await chat.getInbox("assigned")).live?.capability).toEqual(expect.any(String));
    expect((await chat.getChatRoot("team")).unread?.live?.capability).toEqual(expect.any(String));

    request.realtime = false;
    try {
      expect((await chat.getThread(trip.tripId, "team")).live).toBeNull();
      expect((await chat.getInbox("team")).live).toBeNull();
      const off = await chat.getChatRoot("team");
      expect(off.realtimeUrl).toBeNull();
      expect(off.unread?.live).toBeNull();
    } finally {
      request.realtime = true;
    }
  });

  it("renew as the same query, for the same person, while the rule still lets them in", async () => {
    const broker = await makeBroker();
    const brokerPerson: Person = { ...broker, session: sessionOf(broker.userId, ["broker"]) };
    const trip = await tripWithGuest();
    await assignToBroker(trip.tripId, broker.brokerId);
    const other = await tripWithGuest();

    signIn(brokerPerson);
    const thread = await chat.getThread(trip.tripId, "team");
    const renewed = await chat.renewLive({ userId: broker.userId, feed: thread.feed });
    expect(renewed.queryFingerprint).toBe(thread.live?.queryFingerprint);
    const inbox = await chat.getInbox("assigned");
    const inboxRenewed = await chat.renewLive({ userId: broker.userId, feed: inbox.feed });
    expect(inboxRenewed.queryFingerprint).toBe(inbox.live?.queryFingerprint);
    const { unread } = await chat.getChatRoot("assigned");
    const countRenewed = await chat.renewLive({ userId: broker.userId, feed: unread?.feed });
    expect(countRenewed.queryFingerprint).toBe(unread?.live?.queryFingerprint);

    // A page loaded for someone else.
    await denied(chat.renewLive({ userId: admin.userId, feed: thread.feed }), 401);
    // Not every trip's inbox, nor another trip's thread.
    await denied(
      chat.renewLive({ userId: broker.userId, feed: { kind: "inbox", inbox: "team" } }),
      403
    );
    await denied(
      chat.renewLive({
        userId: broker.userId,
        feed: { kind: "thread", tripId: other.tripId, side: "team" },
      }),
      404
    );
    // The trip given to someone else: the next renewal finds nothing for them.
    await inTransaction((tx) =>
      tx.update(trips).set({ staffUserId: admin.userId }).where(eq(trips.id, trip.tripId))
    );
    await denied(chat.renewLive({ userId: broker.userId, feed: thread.feed }), 404);

    // The guest's own, likewise.
    signIn(trip.guest);
    const mine = await chat.getThread(trip.tripId, "guest");
    expect(
      (await chat.renewLive({ userId: trip.guest.userId, feed: mine.feed })).queryFingerprint
    ).toBe(mine.live?.queryFingerprint);
    await denied(
      chat.renewLive({
        userId: trip.guest.userId,
        feed: { kind: "thread", tripId: other.tripId, side: "guest" },
      }),
      404
    );
  });

  it("read again (the poll) for the same person, by the same rule, and nothing else", async () => {
    const broker = await makeBroker();
    const brokerPerson: Person = { ...broker, session: sessionOf(broker.userId, ["broker"]) };
    const trip = await tripWithGuest();
    await assignToBroker(trip.tripId, broker.brokerId);
    const other = await tripWithGuest();
    signIn(trip.guest);
    await send(trip.tripId, "guest", "Is there a cooler?");

    request.realtime = false;
    try {
      signIn(brokerPerson);
      const read = (feed: unknown, userId = broker.userId) => chat.readFeed({ userId, feed });
      const thread = await chat.getThread(trip.tripId, "team");
      expect(await read(thread.feed)).toEqual(thread.rows);
      const inbox = await chat.getInbox("assigned");
      expect(inbox.rows.map((r) => r.trip_id)).toEqual([trip.tripId]);
      expect(await read(inbox.feed)).toEqual(inbox.rows);
      expect(await read({ kind: "unread", inbox: "assigned" })).toEqual([{ unread: 1 }]);

      await denied(read(thread.feed, admin.userId), 401);
      await denied(read({ kind: "thread", tripId: other.tripId, side: "team" }), 404);
      await denied(read({ kind: "unread", inbox: "team" }), 403, TEAM_ONLY);
      signIn(trip.guest);
      await denied(
        read({ kind: "thread", tripId: other.tripId, side: "guest" }, trip.guest.userId),
        404
      );
    } finally {
      request.realtime = true;
    }
  });
});
