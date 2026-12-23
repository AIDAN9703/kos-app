import { and, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { customers, events } from "@/database/schema";
import { isListOnlyCustomer } from "@/features/customers/queries/list-only.reads";
import { linkCustomerToUser, recordConsent } from "@/features/customers/use-cases";
import { joinNews } from "@/features/marketing/news-signup.data";
import { marketingStanding } from "@/features/marketing/queries/contacts.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { systemActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { makeGuest, unique } from "./setup";

/**
 * The news page's form on a real database (rule 14.2): it makes one list-only
 * person per address, joining again changes nothing, it lifts that person's
 * own unsubscribe, and signing up later finds the same person.
 * Written against the fixtures in ./setup and not yet run (npm run test:db).
 */

const request = vi.hoisted(() => ({ n: 0 }));

// A connection of its own per request, so the form's limit never answers.
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": `198.51.100.${++request.n}` }),
}));

const byEmail = (email: string) => db.select().from(customers).where(eq(customers.email, email));
const consentEvents = (customerId: string) =>
  db
    .select()
    .from(events)
    .where(and(eq(events.customerId, customerId), eq(events.type, EVENT_TYPES.CONSENT_CHANGED)));

describe("the news page's form", () => {
  it("puts a new address on the list once, with their own yes on record", async () => {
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

  it("lifts an unsubscribe, and leaves the rest of a known guest alone", async () => {
    const email = `${unique("robin")}@example.test`;
    await joinNews({ email });
    const [person] = await byEmail(email);
    await runUseCase(
      recordConsent,
      { customerId: person.id, kind: "MARKETING_EMAIL", given: false, source: "resend" },
      systemActor("test")
    );
    expect(await marketingStanding(db, person.id)).toMatchObject({ whyNot: "UNSUBSCRIBED" });

    await joinNews({ email });
    const [after] = await byEmail(email);
    expect(after).toMatchObject({ id: person.id, name: person.name, source: "news" });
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
