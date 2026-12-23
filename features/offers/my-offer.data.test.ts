import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckOfferInput, OfferCheck, OfferProblemReason, OfferRow } from "./offer.types";

/** What a visitor is told about a code, with the database, the session and the cookie stood in. */
const m = vi.hoisted(() => ({
  user: null as { id: string; email: string; emailVerified: boolean } | null,
  byUser: null as { id: string; userId: string | null } | null,
  byEmail: null as { id: string; userId: string | null } | null,
  check: null as unknown,
  checkOffer: vi.fn(),
  site: null as unknown,
  siteOfferFor: vi.fn(),
  jar: new Map<string, string>(),
  jarOptions: null as unknown,
  mayTry: true,
  codeTried: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/features/customers/queries/customers.reads", () => ({
  findCustomerByUser: async () => m.byUser,
  findCustomerByEmail: async () => m.byEmail,
}));
vi.mock("@/shared/lib/utils/auth-utils", () => ({
  getSession: async () => m.user && { user: m.user },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (m.jar.has(name) ? { name, value: m.jar.get(name) } : undefined),
    set: (name: string, value: string, options: unknown) => {
      m.jar.set(name, value);
      m.jarOptions = options;
    },
    delete: (name: string) => m.jar.delete(name),
  }),
}));
vi.mock("./code-tries", () => ({
  mayTryCode: async () => m.mayTry,
  codeTried: m.codeTried,
  TRIED_TOO_OFTEN: { reason: "NOT_VALID", message: "Too many tries." },
}));
vi.mock("./queries/offers.reads", () => ({
  checkOffer: m.checkOffer,
  siteOfferFor: m.siteOfferFor,
}));

const data = await import("./my-offer.data");
const { OFFER_CODE_COOKIE, readRememberedCode, rememberCode } = await import("./remembered-code");

const WORKS: OfferCheck = {
  ok: true,
  terms: {
    offerId: "offer-1",
    code: "HOLIDAY",
    percentBps: 1000,
    amountCents: null,
    minCharterCents: null,
  },
  openTo: "ANYONE",
  endsAt: null,
  note: null,
};
const problem = (reason: OfferProblemReason): OfferCheck => ({
  ok: false,
  reason,
  message: `Because ${reason}.`,
});
const SITE = {
  id: "offer-2",
  code: "SUMMER",
  percentBps: 1500,
  amountCents: null,
  minCharterCents: null,
  openTo: "ANYONE",
  endsAt: null,
} as OfferRow;
const SITE_LINE = { code: "SUMMER", works: true, text: "SUMMER: 15% off your charter." };

const askedWith = (): CheckOfferInput => m.checkOffer.mock.calls[0][1];

beforeEach(() => {
  vi.clearAllMocks();
  m.user = null;
  m.byUser = null;
  m.byEmail = null;
  m.check = WORKS;
  m.site = null;
  m.jar.clear();
  m.mayTry = true;
  m.checkOffer.mockImplementation(async () => m.check);
  m.siteOfferFor.mockImplementation(async () => m.site);
});

describe("checkMyCode", () => {
  const check = () => data.checkMyCode({ code: "holiday", charterCents: 100_000 });

  it("asks for nobody when signed out, and for the account's customer when signed in", async () => {
    expect(await check()).toEqual(WORKS);
    expect(askedWith()).toMatchObject({ code: "holiday", charterCents: 100_000, guest: null });

    m.checkOffer.mockClear();
    m.user = { id: "user-robin", email: "robin@example.com", emailVerified: true };
    m.byUser = { id: "customer-robin", userId: "user-robin" };
    await check();
    expect(askedWith().guest).toEqual({ customerId: "customer-robin" });
  });

  it("finds the customer the booking would link by verified email, and never another account's", async () => {
    m.user = { id: "user-robin", email: "robin@example.com", emailVerified: true };
    m.byEmail = { id: "customer-robin", userId: null };
    await check();
    m.byEmail = { id: "customer-robin", userId: "user-dana" };
    await check();
    expect(m.checkOffer.mock.calls.map(([, asked]) => asked.guest)).toEqual([
      { customerId: "customer-robin" },
      { customerId: null },
    ]);
  });

  it("knows nobody by an email that isn't confirmed, and asks for that instead of a sign-in", async () => {
    m.user = { id: "user-robin", email: "robin@example.com", emailVerified: false };
    m.byEmail = { id: "customer-robin", userId: null };
    m.check = problem("SIGN_IN");
    expect(await check()).toMatchObject({
      reason: "SIGN_IN",
      message: "Confirm your email to use this code.",
    });
    expect(askedWith().guest).toBeNull();
    expect(m.codeTried).toHaveBeenCalledWith("holiday", true);

    // Their account's own customer needs no email to be known.
    m.checkOffer.mockClear();
    m.byUser = { id: "customer-robin", userId: "user-robin" };
    await check();
    expect(askedWith().guest).toEqual({ customerId: "customer-robin" });
  });

  it("counts a code that isn't valid as a wrong try, and no other problem", async () => {
    m.check = problem("ENDED");
    await check();
    expect(m.codeTried).toHaveBeenLastCalledWith("holiday", true);
    m.check = problem("NOT_VALID");
    await check();
    expect(m.codeTried).toHaveBeenLastCalledWith("holiday", false);
  });

  it("doesn't look the code up once the address is out of tries", async () => {
    m.mayTry = false;
    expect(await check()).toEqual({ ok: false, reason: "NOT_VALID", message: "Too many tries." });
    expect(m.checkOffer).not.toHaveBeenCalled();
  });
});

describe("the line for this visitor", () => {
  it("says nothing without a code or an offer shown on the website", async () => {
    expect(await data.takeMyOfferLine()).toBeNull();
    expect(m.checkOffer).not.toHaveBeenCalled();
  });

  it("puts the visitor's own code before the website's offer", async () => {
    m.site = SITE;
    expect(await data.takeMyOfferLine()).toEqual(SITE_LINE);
    m.jar.set(OFFER_CODE_COOKIE, "HOLIDAY");
    expect(await data.takeMyOfferLine()).toEqual({
      code: "HOLIDAY",
      works: true,
      text: "HOLIDAY: 10% off your charter.",
    });
    expect(m.jar.has(OFFER_CODE_COOKIE)).toBe(true);
  });

  it("says once that a code is over, then forgets it", async () => {
    m.site = SITE;
    m.jar.set(OFFER_CODE_COOKIE, "HOLIDAY");
    m.check = problem("ENDED");
    // Reading alone (a page that renders) never forgets.
    const over = { code: "HOLIDAY", works: false, text: "Because ENDED." };
    expect(await data.getMyOffer()).toEqual({ line: over, retryCode: null });
    expect(await data.takeMyOfferLine()).toEqual(over);
    expect(m.jar.has(OFFER_CODE_COOKIE)).toBe(false);
    expect(await data.takeMyOfferLine()).toEqual(SITE_LINE);
  });

  it("keeps a code that works once they sign in", async () => {
    m.jar.set(OFFER_CODE_COOKIE, "VIPS2027");
    m.check = problem("SIGN_IN");
    expect(await data.takeMyOfferLine()).toMatchObject({ code: "VIPS2027", works: false });
    expect(m.jar.has(OFFER_CODE_COOKIE)).toBe(true);
  });

  it("says once that a code doesn't work for now, keeps it, and says it when it works", async () => {
    m.site = SITE;
    // Not valid may be a code that hasn't started, so it's kept whether it's real or not.
    for (const reason of ["USED_UP", "NOT_VALID"] as const) {
      m.jar.set(OFFER_CODE_COOKIE, "HOLIDAY");
      m.check = problem(reason);
      const why = { code: "HOLIDAY", works: false, text: `Because ${reason}.` };
      expect(await data.takeMyOfferLine()).toEqual(why);
      expect(await data.takeMyOfferLine()).toEqual(SITE_LINE);
      m.check = WORKS;
      expect(await data.takeMyOfferLine()).toMatchObject({ code: "HOLIDAY", works: true });
      // It worked, so if it stops again that is news.
      m.check = problem(reason);
      expect(await data.takeMyOfferLine()).toEqual(why);
    }
  });

  it("gives the booking page a used-up code to ask about again, only while nobody is known", async () => {
    // Their own open request may be the last use: signed in, it wouldn't count against them.
    m.jar.set(OFFER_CODE_COOKIE, "HOLIDAY.told");
    m.check = problem("USED_UP");
    expect(await data.getMyOffer()).toEqual({ line: null, retryCode: "HOLIDAY" });

    m.user = { id: "user-robin", email: "robin@example.com", emailVerified: true };
    m.byUser = { id: "customer-robin", userId: "user-robin" };
    expect(await data.getMyOffer()).toEqual({ line: null, retryCode: null });

    m.user = null;
    m.check = problem("NOT_VALID");
    expect((await data.getMyOffer()).retryCode).toBeNull();
    m.check = WORKS;
    expect((await data.getMyOffer()).retryCode).toBeNull();
  });

  it("quietly drops a code they've already used, and says nothing to a broker's client", async () => {
    m.jar.set(OFFER_CODE_COOKIE, "HOLIDAY");
    m.check = problem("NOT_ON_THIS_TRIP");
    expect(await data.takeMyOfferLine()).toBeNull();
    m.site = SITE;
    m.check = problem("ALREADY_USED");
    expect(await data.takeMyOfferLine()).toEqual(SITE_LINE);
    expect(m.jar.has(OFFER_CODE_COOKIE)).toBe(false);
  });

  it("skips the remembered code, without forgetting it, when the address is out of tries", async () => {
    m.jar.set(OFFER_CODE_COOKIE, "HOLIDAY");
    m.mayTry = false;
    m.site = SITE;
    expect(await data.takeMyOfferLine()).toEqual(SITE_LINE);
    expect(m.checkOffer).not.toHaveBeenCalled();
    expect(m.jar.has(OFFER_CODE_COOKIE)).toBe(true);
  });
});

describe("the remembered code", () => {
  it("keeps a clean code for 30 days where no script can read it", async () => {
    expect(await rememberCode(" holi day ")).toBe(true);
    expect(await readRememberedCode()).toEqual({ code: "HOLIDAY", told: false });
    expect(m.jarOptions).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 2_592_000,
    });
  });

  it("leaves what can't be a code alone, in the link or in the cookie", async () => {
    m.jar.set(OFFER_CODE_COOKIE, "HOLIDAY");
    expect(await rememberCode("<script>")).toBe(false);
    expect(await readRememberedCode()).toEqual({ code: "HOLIDAY", told: false });
    m.jar.set(OFFER_CODE_COOKIE, "no!");
    expect(await readRememberedCode()).toBeNull();
  });
});
