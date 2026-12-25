import { randomInt } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { customers, events } from "@/database/schema";
import { isListOnlyCustomer } from "@/features/customers/queries/list-only.reads";
import { linkCustomerToUser, recordConsent } from "@/features/customers/use-cases";
import { PROFILE_CONSENT_SOURCE } from "@/features/marketing/domain/mailable";
import { joinNews } from "@/features/marketing/news-signup.data";
import { marketingStanding } from "@/features/marketing/queries/contacts.reads";
import { recordResendUnsubscribes } from "@/features/marketing/use-cases";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { systemActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { makeGuest, makeStaff, unique } from "./setup";

/**
 * The news page's form on a real database (rule 14.2): it makes one list-only
 * person per address, joining again changes nothing, it never lifts an
 * unsubscribe, and signing up later finds the same person.
 */

// A connection of its own per request, so the form's limit (counted in the database) never answers.
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({
      "x-forwarded-for": `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`,
    }),
}));

const byEmail = (email: string) => db.select().from(customers).where(eq(customers.email, email));
const consentEvents = (customerId: string) =>
  db
    .select()
    .from(events)
    .where(and(eq(events.customerId, customerId), eq(events.type, EVENT_TYPES.CONSENT_CHANGED)));

describe("the news page's form", () => {
  it("puts a new address on the list once, with how it came on record", async () => {
    const email = `${unique("dana")}@example.test`;
    await joinNews({ email: ` ${email.toUpperCase()} ` });
    await joinNews({ email });

    const people = await byEmail(email);
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({
      name: email.split("@")[0],
      source: "news",
      marketingConsentSource: "news form",
      marketingUnsubscribedAt: null,
      smsConsentAt: null,
      userId: null,
    });
    expect(people[0].marketingConsentAt).not.toBeNull();
    expect(await isListOnlyCustomer(db, people[0].id)).toBe(true);
    expect(await marketingStanding(db, people[0].id)).toMatchObject({ whyNot: null });
    expect(await consentEvents(people[0].id)).toHaveLength(1);
  });

  it("never lifts an unsubscribe, whatever put it there, and changes nothing else", async () => {
    const inResend = { contactId: unique("rc"), deleted: false };
    // The link in an email, a spam complaint, and a campaign that bounced for good.
    for (const how of [{ inResend }, { inResend: null }, { inResend: null, bounced: true }]) {
      const email = `${unique("robin")}@example.test`;
      await joinNews({ email });
      await runUseCase(
        recordResendUnsubscribes,
        { emails: [email], at: new Date(), ...how },
        systemActor("test")
      );
      const before = await byEmail(email);
      expect(await marketingStanding(db, before[0].id)).toMatchObject({ whyNot: "UNSUBSCRIBED" });

      await joinNews({ email });
      expect(await byEmail(email)).toEqual(before);
      expect(await marketingStanding(db, before[0].id)).toMatchObject({ whyNot: "UNSUBSCRIBED" });
    }
  });

  it("leaves it to the person: News in their profile, signed in, puts them back on", async () => {
    const guest = await makeGuest();
    await joinNews({ email: guest.email });
    const [person] = await byEmail(guest.email);
    const staff = await makeStaff(["marketing"]);
    const change = { customerId: person.id, kind: "MARKETING_EMAIL" as const };
    await runUseCase(recordConsent, { ...change, given: false, source: "staff" }, staff.actor);
    await joinNews({ email: guest.email });
    expect(await marketingStanding(db, person.id)).toMatchObject({ whyNot: "UNSUBSCRIBED" });

    await runUseCase(linkCustomerToUser, { userId: guest.userId }, systemActor("test"));
    await runUseCase(
      recordConsent,
      { ...change, given: true, source: PROFILE_CONSENT_SOURCE },
      guest.actor
    );
    expect(await marketingStanding(db, person.id)).toMatchObject({ whyNot: null });
  });

  it("is the same person when they sign up with that email later", async () => {
    const guest = await makeGuest();
    await joinNews({ email: guest.email });
    const [listed] = await byEmail(guest.email);
    await runUseCase(linkCustomerToUser, { userId: guest.userId }, systemActor("test"));

    const people = await byEmail(guest.email);
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({ id: listed.id, userId: guest.userId });
    expect(await isListOnlyCustomer(db, listed.id)).toBe(false);
  });
});
