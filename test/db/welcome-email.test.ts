import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/database/client";
import {
  appSettings,
  customers,
  events,
  messages,
  tripLines,
  trips,
  users,
} from "@/database/schema";
import { deleteGuest, linkCustomerToUser, recordConsent } from "@/features/customers/use-cases";
import { dedupeKeys } from "@/features/jobs/jobs/dedupe-keys";
import { welcomeEmails } from "@/features/jobs/jobs/welcome-email";
import { WELCOME_WORDS } from "@/features/marketing/domain/welcome-email";
import type { EmailWords } from "@/features/marketing/marketing.types";
import {
  getWelcomeSettings,
  peopleToWelcome,
  welcomeResults,
} from "@/features/marketing/queries/welcome.reads";
import { unsubscribeLinks } from "@/features/marketing/unsubscribe-link";
import { unsubscribeByLink } from "@/features/marketing/unsubscribe.data";
import { saveWelcomeEmail } from "@/features/marketing/use-cases/welcome-email";
import { changeOffer, createOffer, deleteOffer, turnOffer } from "@/features/offers/use-cases";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { teamToday } from "@/shared/domain/local-time";
import { RULES } from "@/shared/domain/policy";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { systemActor } from "@/shared/lib/auth/actor";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { tripTotalCents } from "@/shared/money";
import {
  makeBoat,
  makeBroker,
  makeClient,
  makeStaff,
  messagesKeyed,
  outside,
  tripWindow,
  unique,
} from "./setup";

/**
 * The welcome email on a real database (rule 14.6): who gets it, that they get it once however
 * often the job runs, and its unsubscribe link. The tests run off the live site, so only
 * @resend.dev addresses are written to, and every fixture has one.
 */

const HOUR_MS = 3_600_000;
const ADDRESS = "1 Test Dock, Miami, FL 33101";
const ago = (hours: number) => new Date(Date.now() - hours * HOUR_MS);

let marketing: StaffActor;
let admin: StaffActor;
let before: {
  welcomeEmailOnAt: Date | null;
  welcomeOfferId: string | null;
  welcomeEmailWords: EmailWords | null;
  mailingAddress: string | null;
};

const setSettings = (set: Partial<typeof before>) =>
  db.update(appSettings).set(set).where(eq(appSettings.id, 1));

/** The one settings row belongs to every test file: it goes back as it was. */
beforeAll(async () => {
  marketing = (await makeStaff(["marketing"])).actor;
  admin = (await makeStaff()).actor;
  [before] = await db
    .select({
      welcomeEmailOnAt: appSettings.welcomeEmailOnAt,
      welcomeOfferId: appSettings.welcomeOfferId,
      welcomeEmailWords: appSettings.welcomeEmailWords,
      mailingAddress: appSettings.mailingAddress,
    })
    .from(appSettings)
    .where(eq(appSettings.id, 1));
});
afterAll(() => setSettings(before));

/** On since 10 days ago, with no offer. */
beforeEach(() =>
  setSettings({
    welcomeEmailOnAt: ago(240),
    welcomeOfferId: null,
    welcomeEmailWords: null,
    mailingAddress: ADDRESS,
  })
);

/** Someone who signed up two hours ago: their login, and the guest record made with it. */
async function signUp(
  over: Partial<typeof users.$inferInsert> = {}
): Promise<{ userId: string; customerId: string; email: string }> {
  const name = unique("welcome");
  const createdAt = over.createdAt ?? ago(2);
  const [user] = await inTransaction((tx) =>
    tx
      .insert(users)
      .values({
        email: `${name}@resend.dev`,
        name: "Robin Reef",
        role: "customer",
        emailVerified: true,
        firstSignedInAt: createdAt,
        ...over,
        createdAt,
      })
      .returning({ id: users.id, email: users.email })
  );
  // A login with no confirmed email gets no guest record of its own, so that one is linked by hand.
  const customerId =
    over.emailVerified === false
      ? (await makeClient(null, { email: user.email, userId: user.id })).customerId
      : (await runUseCase(linkCustomerToUser, { userId: user.id }, systemActor("test")))
          .customerId!;
  return { userId: user.id, customerId, email: user.email };
}

const isDue = async (customerId: string) =>
  (await peopleToWelcome(db, { now: new Date(), testAddressesOnly: true, limit: 1, customerId }))
    .length === 1;
const run = () => welcomeEmails(new Date());
const rowsOf = (customerId: string) => messagesKeyed(dedupeKeys.welcome(customerId));
/** The emails handed to Resend for this person. The send's key is their message row's id. */
async function mailsTo(customerId: string) {
  const ids = (await rowsOf(customerId)).map((m) => m.id);
  return outside.emails.filter((e) => ids.some((id) => e.idempotencyKey.includes(id)));
}

/** A trip on a boat of its own, as staff add it: quoted, with the code if given. */
async function addTrip(customerId: string, offerCode?: string): Promise<string> {
  const { boatId } = await makeBoat();
  const { tripId } = await runUseCase(
    createTrip,
    {
      customer: { customerId },
      boats: [{ boatId, ...tripWindow(30), guestCount: 4 }],
      source: "PHONE",
      price: { addOns: [], offerCode },
      send: { email: false, sms: false },
      ownerOk: { via: "PHONE" },
      acknowledgeWarnings: true,
    },
    admin
  );
  return tripId;
}

/** 10% off for everyone, made by an admin: Marketing sees offers but makes none. */
async function makeOffer() {
  const code = unique("W").replace(/-/g, "").toUpperCase().slice(-20);
  const fields = {
    name: "Test offer",
    code,
    percentBps: 1000,
    amountCents: null,
    minCharterCents: null,
    openTo: "ANYONE" as const,
    startsOn: teamToday(new Date()),
    bookBy: null,
    maxUses: null,
    showOnSite: false,
    pickedCustomerIds: [],
  };
  const { offerId } = await runUseCase(createOffer, fields, admin);
  return { offerId, code, fields };
}

describe("who gets the welcome email", () => {
  it("is someone who signed up between an hour and 3 days ago, since it was switched on", async () => {
    expect(await isDue((await signUp()).customerId)).toBe(true);
    expect(await isDue((await signUp({ createdAt: ago(0.9) })).customerId)).toBe(false);
    expect(await isDue((await signUp({ createdAt: ago(71) })).customerId)).toBe(true);
    expect(await isDue((await signUp({ createdAt: ago(73) })).customerId)).toBe(false);

    const early = await signUp({ createdAt: ago(5) });
    await setSettings({ welcomeEmailOnAt: ago(4) });
    expect(await isDue(early.customerId)).toBe(false);
    await setSettings({ welcomeEmailOnAt: null });
    expect(await isDue((await signUp()).customerId)).toBe(false);
  });

  it("isn't a login staff made, or one whose email isn't confirmed", async () => {
    // Never signed in, and signed in the day after staff made it.
    expect(await isDue((await signUp({ firstSignedInAt: null })).customerId)).toBe(false);
    const made = await signUp({ createdAt: ago(30), firstSignedInAt: ago(3) });
    expect(await isDue(made.customerId)).toBe(false);
    expect(await isDue((await signUp({ emailVerified: false })).customerId)).toBe(false);
  });

  it("isn't someone whose guest record has another address than the one they confirmed", async () => {
    const guest = await signUp();
    await db
      .update(customers)
      .set({ email: `${unique("other")}@resend.dev` })
      .where(eq(customers.id, guest.customerId));
    expect(await isDue(guest.customerId)).toBe(false);
  });

  it("isn't anyone the mailing-list rule leaves out", async () => {
    const real = await signUp({ email: `${unique("dana")}@example.test` });
    expect(await isDue(real.customerId)).toBe(false);

    const captain = await signUp({ role: "customer,captain" });
    expect(await isDue(captain.customerId)).toBe(false);

    const { brokerId } = await makeBroker();
    const client = await signUp();
    await db.update(customers).set({ brokerId }).where(eq(customers.id, client.customerId));
    expect(await isDue(client.customerId)).toBe(false);

    const gone = await signUp({ banned: true });
    expect(await isDue(gone.customerId)).toBe(false);
  });

  it("isn't someone with a trip, a checkout they're still in included", async () => {
    const guest = await signUp();
    expect(await isDue(guest.customerId)).toBe(true);
    const tripId = await addTrip(guest.customerId);
    expect(await isDue(guest.customerId)).toBe(false);
    // As an Instant Book makes it: on nobody's list until it's paid.
    await db
      .update(trips)
      .set({ hiddenUntilPaid: true, bookedVia: "INSTANT_BOOK" })
      .where(eq(trips.id, tripId));
    expect(await isDue(guest.customerId)).toBe(false);
  });
});

describe("the job", () => {
  it("writes to someone once, however often it runs, two runs at once included", async () => {
    const guest = await signUp();
    await Promise.all([run(), run()]);
    await run();
    const rows = await rowsOf(guest.customerId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: "SENT",
      template: "guest.welcome",
      toAddress: guest.email,
      customerId: guest.customerId,
      tripId: null,
    });
    const mails = await mailsTo(guest.customerId);
    expect(mails).toHaveLength(1);
    expect(mails[0].text).toContain(ADDRESS);
    expect(mails[0].text).toContain(unsubscribeLinks(guest.customerId).page);
  });

  it("sends nothing while it's off, or without the company's mailing address", async () => {
    const guest = await signUp();
    for (const settings of [{ welcomeEmailOnAt: null }, { mailingAddress: null }]) {
      await setSettings({ welcomeEmailOnAt: ago(240), mailingAddress: ADDRESS, ...settings });
      await run();
      expect(await rowsOf(guest.customerId)).toHaveLength(0);
    }
  });

  it("goes on where a run stopped halfway, and tries a failed one again until the last try", async () => {
    const guest = await signUp();
    const row = {
      dedupeKey: dedupeKeys.welcome(guest.customerId),
      channel: "EMAIL" as const,
      template: "guest.welcome",
      toAddress: guest.email,
      data: {},
      customerId: guest.customerId,
      attempts: 1,
    };
    // The server stopped in the middle of this one a minute ago: it may still go out.
    await db.insert(messages).values({ ...row, status: "SENDING", updatedAt: ago(1 / 60) });
    await run();
    expect(await rowsOf(guest.customerId)).toMatchObject([{ status: "SENDING", attempts: 1 }]);
    const set = (over: Partial<typeof messages.$inferInsert>) =>
      db.update(messages).set(over).where(eq(messages.dedupeKey, row.dedupeKey));
    await set({ updatedAt: ago(0.5) });
    await run();
    expect(await rowsOf(guest.customerId)).toMatchObject([{ status: "SENT", attempts: 2 }]);

    await set({ status: "FAILED", attempts: RULES.messageRetryLimit });
    expect(await isDue(guest.customerId)).toBe(false);
    await set({ attempts: RULES.messageRetryLimit - 1 });
    await run();
    expect(await rowsOf(guest.customerId)).toMatchObject([{ status: "SENT" }]);
  });

  it("carries the offer's code, holds it, and goes without it once it's turned off", async () => {
    const { offerId, code, fields } = await makeOffer();
    await setSettings({ welcomeOfferId: offerId });
    const first = await signUp();
    await run();
    expect((await mailsTo(first.customerId))[0].text).toContain(code);

    // Out of the welcome email again: people have the code, so what it gives stays and so does it.
    await setSettings({ welcomeOfferId: null });
    await expect(
      runUseCase(changeOffer, { offerId, fields: { ...fields, percentBps: 500 } }, admin)
    ).rejects.toThrow(/has been emailed to customers/);
    await expect(runUseCase(deleteOffer, { offerId }, admin)).rejects.toThrow(
      /has been emailed to customers and can't be deleted/
    );
    await setSettings({ welcomeOfferId: offerId });

    await runUseCase(turnOffer, { offerId, on: false }, admin);
    const second = await signUp();
    await run();
    const [mail] = await mailsTo(second.customerId);
    expect(mail.text).not.toContain(code);
  });

  it("never writes twice to someone whose record was deleted, and lets staff delete them", async () => {
    const guest = await signUp();
    await run();
    const { customerId, userId } = guest;
    await runUseCase(deleteGuest, { customerId, userId }, admin);
    // The same person signs up again: a new login and a new guest record.
    const again = await signUp({ email: guest.email });
    expect(again.customerId).not.toBe(guest.customerId);
    expect(await isDue(again.customerId)).toBe(false);
  });

  it("writes once to someone who was on the mailing list before they signed up", async () => {
    const email = `${unique("list")}@resend.dev`;
    const listed = await makeClient(null, { email });
    const guest = await signUp({ email });
    expect(guest.customerId).toBe(listed.customerId);
    await run();
    expect(await rowsOf(guest.customerId)).toMatchObject([{ status: "SENT" }]);
  });
});

describe("its unsubscribe link", () => {
  const tokenOf = (customerId: string) => unsubscribeLinks(customerId).page.split("/").at(-1)!;
  const consentEvents = (customerId: string) =>
    db
      .select()
      .from(events)
      .where(and(eq(events.customerId, customerId), eq(events.type, EVENT_TYPES.CONSENT_CHANGED)))
      .orderBy(asc(events.createdAt));

  it("takes them off the list once, logs it, and leaves Resend to hear it", async () => {
    const guest = await signUp();
    await db
      .update(customers)
      .set({ resendContactId: unique("rc"), resendSyncedAt: new Date() })
      .where(eq(customers.id, guest.customerId));
    const logged = (await consentEvents(guest.customerId)).length;

    expect(await unsubscribeByLink(tokenOf(guest.customerId))).toBe(true);
    expect(await unsubscribeByLink(tokenOf(guest.customerId))).toBe(true);
    const [person] = await db.select().from(customers).where(eq(customers.id, guest.customerId));
    expect(person.marketingUnsubscribedAt).not.toBeNull();
    expect(person.resendSyncedAt).toBeNull();
    const history = await consentEvents(guest.customerId);
    expect(history).toHaveLength(logged + 1);
    expect(history.at(-1)).toMatchObject({ actorKind: "SYSTEM", actorUserId: null });
  });

  it("still works once their record was deleted and they're back under a new one", async () => {
    const guest = await signUp();
    await run();
    const { customerId, userId, email } = guest;
    await runUseCase(deleteGuest, { customerId, userId }, admin);
    // Nobody has the address now: there's nobody to unsubscribe.
    expect(await unsubscribeByLink(tokenOf(customerId))).toBe(false);
    const again = await signUp({ email });
    expect(await unsubscribeByLink(tokenOf(customerId))).toBe(true);
    const [person] = await db.select().from(customers).where(eq(customers.id, again.customerId));
    expect(person.marketingUnsubscribedAt).not.toBeNull();
  });

  it("stops the welcome email of someone who unsubscribed a minute ago", async () => {
    const guest = await signUp();
    await runUseCase(
      recordConsent,
      { customerId: guest.customerId, kind: "MARKETING_EMAIL", given: false, source: "staff" },
      marketing
    );
    await run();
    expect(await rowsOf(guest.customerId)).toHaveLength(0);
  });

  it("does nothing for a link that isn't KOS's", async () => {
    const guest = await signUp();
    const token = tokenOf(guest.customerId);
    const other = tokenOf((await signUp()).customerId);
    // One person's id with another's signature.
    const mixed = token.slice(0, 22) + other.slice(22);
    for (const bad of ["", "nope", mixed]) expect(await unsubscribeByLink(bad)).toBe(false);
    const [person] = await db.select().from(customers).where(eq(customers.id, guest.customerId));
    expect(person.marketingUnsubscribedAt).toBeNull();
  });
});

describe("turning it on and off", () => {
  const changes = (userId: string) =>
    db
      .select({ summary: events.summary, after: events.after })
      .from(events)
      .where(
        and(eq(events.subjectUserId, userId), eq(events.type, EVENT_TYPES.WELCOME_EMAIL_CHANGED))
      );

  it("starts from now each time, and says who did it, with which code", async () => {
    const someone = (await makeStaff(["marketing"])).actor;
    const { offerId, code } = await makeOffer();
    const guest = await signUp();
    await runUseCase(saveWelcomeEmail, { on: false, offerId: null }, someone);
    await runUseCase(saveWelcomeEmail, { on: true, offerId }, someone);
    expect(await getWelcomeSettings(db)).toMatchObject({ offerId, mailingAddress: ADDRESS });
    // Signed up two hours ago, while it was off: not one of the new accounts.
    expect(await isDue(guest.customerId)).toBe(false);
    expect((await changes(someone.userId)).map((e) => e.summary).sort()).toEqual([
      "Welcome email turned off",
      `Welcome email turned on, with ${code}`,
    ]);
  });

  it("saves the switch and the offer apart, so neither undoes the other", async () => {
    const { offerId } = await makeOffer();
    const { onAt } = await getWelcomeSettings(db);
    await runUseCase(saveWelcomeEmail, { offerId }, marketing);
    expect(await getWelcomeSettings(db)).toMatchObject({ onAt, offerId });
    await runUseCase(saveWelcomeEmail, { on: false }, marketing);
    expect(await getWelcomeSettings(db)).toMatchObject({ onAt: null, offerId });
  });

  it("keeps the team's words, sends them, and goes back to its own", async () => {
    const someone = (await makeStaff(["marketing"])).actor;
    const kept = () =>
      db
        .select({ words: appSettings.welcomeEmailWords })
        .from(appSettings)
        .where(eq(appSettings.id, 1));
    expect((await getWelcomeSettings(db)).words).toEqual(WELCOME_WORDS);

    const words = { ...WELCOME_WORDS, subject: "Welcome aboard", body: "Hello {{first_name}}." };
    await runUseCase(saveWelcomeEmail, { words }, someone);
    expect((await getWelcomeSettings(db)).words).toEqual(words);
    const guest = await signUp();
    await run();
    expect(await rowsOf(guest.customerId)).toMatchObject([
      { status: "SENT", subject: "Welcome aboard", data: { payload: { words } } },
    ]);

    await runUseCase(saveWelcomeEmail, { words: WELCOME_WORDS }, someone);
    expect(await kept()).toEqual([{ words: null }]);
    expect((await changes(someone.userId)).map((e) => e.summary)).toEqual([
      "Welcome email's content changed",
      "Welcome email's content changed",
    ]);
  });

  it("needs the company's mailing address", async () => {
    await setSettings({ welcomeEmailOnAt: null, mailingAddress: null });
    await expect(
      runUseCase(saveWelcomeEmail, { on: true, offerId: null }, marketing)
    ).rejects.toThrow("Add a mailing address.");
    expect((await getWelcomeSettings(db)).onAt).toBeNull();
  });

  it("counts who got it, and who of them booked with its offer", async () => {
    const { offerId, code } = await makeOffer();
    await setSettings({ welcomeOfferId: offerId });
    const was = await welcomeResults(db, offerId);
    expect(was.booked).toBe(0);
    const [robin] = [await signUp(), await signUp()];
    await run();
    // Asked for it only: that's no booking yet.
    const tripId = await addTrip(robin.customerId, code);
    expect(await welcomeResults(db, offerId)).toMatchObject({ booked: 0 });

    const lines = await db.select().from(tripLines).where(eq(tripLines.tripId, tripId));
    await runUseCase(
      recordManualPayment,
      {
        tripId,
        amountCents: tripTotalCents(lines),
        method: "ZELLE",
        receivedAt: new Date(),
        reference: unique("zelle"),
        idempotencyKey: unique("pay"),
      },
      admin
    );
    // Someone who never got the email books with the same code: not the email's doing.
    const other = await makeClient(null);
    await addTrip(other.customerId, code);
    const now = await welcomeResults(db, offerId);
    expect(now.sent).toBeGreaterThanOrEqual(was.sent + 2);
    expect(now.booked).toBe(1);
    expect(await welcomeResults(db, null)).toMatchObject({ booked: null });
  });
});
