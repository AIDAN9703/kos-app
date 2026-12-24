import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import { WELCOME_WORDS } from "../domain/welcome-email";
import type { EmailWords } from "../marketing.types";
import type { WelcomeSettings } from "../queries/welcome.reads";

/** Turning the welcome email on and off, against an in-memory settings row and history log. */
const store = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
  events: [] as Record<string, unknown>[],
  offers: {} as Record<string, Record<string, unknown>>,
}));

vi.mock("@/features/history/log", () => ({
  logEvent: async (_ctx: unknown, e: Record<string, unknown>) => void store.events.push(e),
}));
vi.mock("@/features/offers/queries/offers.reads", () => ({
  getOfferSummary: async (_q: unknown, id: string) => store.offers[id] ?? null,
}));
vi.mock("../queries/welcome.writes", () => ({
  lockWelcomeSettings: async () => ({ ...store.settings }),
  updateWelcomeSettings: async (_tx: unknown, s: Record<string, unknown>) =>
    void Object.assign(store.settings, s),
}));

const { saveWelcomeEmail } = await import("./welcome-email");

const NOW = new Date("2026-12-23T15:00:00Z");
const EARLIER = new Date("2026-12-20T15:00:00Z");
const robin: Actor = { kind: "STAFF", userId: "staff-robin", roles: ["marketing"] };
const ctx = (actor: Actor = robin): Ctx => ({
  tx: {} as Tx,
  actor,
  now: NOW,
  after: () => {},
});
const offer = (code: string, over: Record<string, unknown> = {}) => ({
  id: code,
  code,
  name: code,
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
  openTo: "ANYONE",
  startsAt: EARLIER,
  endsAt: null,
  status: "LIVE",
  ...over,
});
const save = (
  input: { on?: boolean; offerId?: string | null; words?: EmailWords },
  actor?: Actor
) => saveWelcomeEmail(ctx(actor), input);
const refusal = (input: Parameters<typeof save>[0]) =>
  save(input).then(
    () => null,
    (error: Error) => error
  );

beforeEach(() => {
  store.settings = {
    onAt: null,
    offerId: null,
    words: WELCOME_WORDS,
    mailingAddress: "1 Test Dock, Miami, FL 33101",
  } satisfies WelcomeSettings;
  store.events = [];
  store.offers = {
    HOLIDAY: offer("HOLIDAY"),
    SOON: offer("SOON", { status: "COMING_UP", startsAt: new Date("2026-12-26T05:00:00Z") }),
    OVER: offer("OVER", { status: "ENDED", endsAt: EARLIER }),
    PICKED: offer("PICKED", { openTo: "PICKED" }),
  };
});

describe("saveWelcomeEmail (rule 14.6)", () => {
  it("is Marketing's, admins' and super admins'", async () => {
    for (const actor of [
      { kind: "STAFF", userId: "u", roles: ["broker"] },
      { kind: "STAFF", userId: "u", roles: ["ops"] },
      { kind: "GUEST", userId: "u" },
    ] as Actor[]) {
      await expect(save({ on: true, offerId: null }, actor)).rejects.toThrow(AccessDenied);
    }
    expect(store.settings.onAt).toBeNull();
  });

  it("turns on from now, and says who did it and with which code", async () => {
    await save({ on: true, offerId: "HOLIDAY" });
    expect(store.settings).toMatchObject({ onAt: NOW, offerId: "HOLIDAY" });
    expect(store.events).toEqual([
      {
        subjectUserId: "staff-robin",
        type: "marketing.welcome_changed",
        summary: "Welcome email turned on, with HOLIDAY",
        before: { onAt: null, offerId: null },
        after: { onAt: NOW, offerId: "HOLIDAY" },
        data: { code: "HOLIDAY" },
      },
    ]);
  });

  it("keeps its start when only the offer changes, and starts over after being off", async () => {
    store.settings.onAt = EARLIER;
    await save({ on: true, offerId: "HOLIDAY" });
    expect(store.settings.onAt).toBe(EARLIER);
    await save({ on: true, offerId: null });
    await save({ on: false, offerId: null });
    expect(store.settings.onAt).toBeNull();
    await save({ on: true, offerId: null });
    expect(store.settings.onAt).toBe(NOW);
    expect(store.events.map((e) => e.summary)).toEqual([
      "Welcome email's offer changed to HOLIDAY",
      "Welcome email's offer taken out",
      "Welcome email turned off",
      "Welcome email turned on, with no offer",
    ]);
  });

  it("leaves the switch alone for a new offer, and the offer alone for the switch", async () => {
    // Someone turned it off since this page was read: the offer they pick doesn't turn it on.
    await save({ offerId: "HOLIDAY" });
    expect(store.settings).toMatchObject({ onAt: null, offerId: "HOLIDAY" });
    store.settings.onAt = EARLIER;
    await save({ offerId: "SOON" });
    expect(store.settings).toMatchObject({ onAt: EARLIER, offerId: "SOON" });
    await save({ on: false });
    expect(store.settings).toMatchObject({ onAt: null, offerId: "SOON" });
    await save({ on: true });
    expect(store.settings).toMatchObject({ onAt: NOW, offerId: "SOON" });
  });

  it("changes its words, on or off, and says so with the old ones beside them", async () => {
    const words = { ...WELCOME_WORDS, subject: "Welcome aboard" };
    await save({ words });
    expect(store.settings).toMatchObject({ onAt: null, offerId: null, words });
    expect(store.events).toEqual([
      expect.objectContaining({
        summary: "Welcome email's content changed",
        before: { onAt: null, offerId: null, words: WELCOME_WORDS },
        after: { onAt: null, offerId: null, words },
      }),
    ]);
    // Turned on with new words at once: one event, and the switch leaves them alone after.
    await save({ on: true, words: WELCOME_WORDS });
    expect(store.settings).toMatchObject({ onAt: NOW, words: WELCOME_WORDS });
    expect(store.events[1].summary).toBe("Welcome email turned on, with no offer");
    await save({ on: false });
    expect(store.settings.words).toBe(WELCOME_WORDS);
    expect(store.events[2].after).toEqual({ onAt: null, offerId: null });
  });

  it("keeps no words that couldn't go out", async () => {
    for (const [over, message] of [
      [{ subject: " " }, "Enter a subject line."],
      [{ heading: "", body: "" }, "Enter a headline or body."],
      [{ buttonLabel: "Book" }, "Enter a button link."],
    ] as const) {
      const words = { ...WELCOME_WORDS, ...over };
      expect((await refusal({ words }))?.message).toBe(message);
    }
    expect(store.settings.words).toBe(WELCOME_WORDS);
    expect(store.events).toEqual([]);
  });

  it("writes nothing when nothing changed", async () => {
    await save({ on: false, offerId: null, words: { ...WELCOME_WORDS } });
    expect(store.events).toEqual([]);
  });

  it("can't be turned on without the company's mailing address", async () => {
    store.settings.mailingAddress = null;
    expect((await refusal({ on: true, offerId: null }))?.message).toBe(
      "Add a mailing address. US law requires one in every marketing email."
    );
    expect(store.settings.onAt).toBeNull();
  });

  it("takes an offer that's on or coming up, and refuses any other, saying why", async () => {
    await save({ on: true, offerId: "SOON" });
    expect(store.settings.offerId).toBe("SOON");
    for (const [id, words] of [
      ["OVER", "OVER expired on Dec 20."],
      ["PICKED", "PICKED is limited to specific customers."],
      ["GONE", "This offer can't be used in an email."],
    ]) {
      const error = await refusal({ on: true, offerId: id });
      expect(error, id).toBeInstanceOf(InvalidFields);
      expect(error?.message, id).toContain(words);
    }
    expect(store.settings.offerId).toBe("SOON");
  });

  it("can be turned off with an offer that has ended, but not back on with it", async () => {
    Object.assign(store.settings, { onAt: EARLIER, offerId: "OVER" });
    await save({ on: false, offerId: "OVER" });
    expect(store.settings).toMatchObject({ onAt: null, offerId: "OVER" });
    expect((await refusal({ on: true, offerId: "OVER" }))?.message).toContain("OVER expired");
  });
});
