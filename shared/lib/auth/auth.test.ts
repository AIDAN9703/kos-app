import { describe, expect, it, vi } from "vitest";

// The config only touches the database inside its hooks; nothing here reaches them.
vi.mock("@/database/client", () => ({ db: {}, pool: {} }));
// Account emails: record what would go out instead of sending it.
const sendNow = vi.hoisted(() => vi.fn(async (_message: unknown) => true));
vi.mock("@/features/messaging/send", () => ({ sendNow }));
vi.mock("@vercel/functions", () => ({ waitUntil: (work: Promise<unknown>) => work }));
// The first sign-in's write: recorded, inside a stand-in transaction.
const firstSignIn = vi.hoisted(() => ({
  tx: { name: "tx" },
  mark: vi.fn(async (_tx: unknown, _userId: string, _at: Date) => {}),
}));
vi.mock("@/features/auth/queries/sessions.writes", () => ({ markFirstSignIn: firstSignIn.mark }));
vi.mock("@/shared/lib/use-case", () => ({
  runUseCase: vi.fn(),
  inTransaction: (work: (tx: unknown) => Promise<unknown>) => work(firstSignIn.tx),
}));

const {
  auth,
  confirmedFromOutside,
  fromMobileApp,
  markFirstSignInHook,
  oldEmailLinkTarget,
  provenEmail,
  redirectsToMobileApp,
  signedInAs,
} = await import("./auth");

/** Every endpoint path Better Auth serves with this config, plugins included. */
const endpointPaths = Object.values(auth.api as Record<string, { path?: unknown }>)
  .map((endpoint) => endpoint.path)
  .filter((path): path is string => typeof path === "string");

describe("Better Auth's admin endpoints", () => {
  const adminPaths = endpointPaths.filter((path) => path.startsWith("/admin/"));

  it("finds the admin plugin's endpoints to check", () => {
    expect(adminPaths).toContain("/admin/update-user");
    expect(adminPaths).toContain("/admin/get-user");
    expect(adminPaths.length).toBeGreaterThanOrEqual(15);
  });

  it("are all off over HTTP, so an upgrade can't add an open one", () => {
    const disabled = new Set(auth.options.disabledPaths);
    expect(adminPaths.filter((path) => !disabled.has(path))).toEqual([]);
  });

  it("answer 404 to the browser", async () => {
    // The control: this handler does route (a signed-out session read answers null).
    const control = await auth.handler(
      new Request(new URL("/api/auth/get-session", auth.options.baseURL))
    );
    expect(control.status).toBe(200);
    for (const path of ["/admin/set-role", "/admin/update-user", "/admin/impersonate-user"]) {
      const response = await auth.handler(
        new Request(new URL(`/api/auth${path}`, auth.options.baseURL), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ userId: "someone", role: "admin" }),
        })
      );
      expect(response.status, path).toBe(404);
    }
  });

  it("stay callable from the server (auth.api), which features/users relies on", () => {
    expect(typeof auth.api.setRole).toBe("function");
    expect(typeof auth.api.createUser).toBe("function");
    expect(typeof auth.api.banUser).toBe("function");
    expect(typeof auth.api.removeUser).toBe("function");
  });
});

describe("Better Auth's schema check, which every auth call waits on", () => {
  it("passes against the Drizzle tables", async () => {
    const context = await auth.$context;
    expect(context.checkSchema).toBeTypeOf("function");
    // Throws SchemaMismatchError when a table can't hold what Better Auth writes:
    // a field or plugin whose column or table isn't in the Drizzle schema fails here.
    await context.checkSchema?.();
  });
});

describe("the first sign-in, recorded on the login", () => {
  const MARIA = "5b0f3a2e-8f9c-4d1a-9a57-0c2d3e4f5a6b";
  const session = (o: Record<string, unknown> = {}) => ({
    id: "s1",
    userId: MARIA,
    token: "t",
    expiresAt: new Date("2026-11-13T15:00:00Z"),
    createdAt: new Date("2026-11-06T15:00:00Z"),
    updatedAt: new Date("2026-11-06T15:00:00Z"),
    ...o,
  });

  it("is Better Auth's session after-hook, and not one of its user fields", () => {
    expect(auth.options.databaseHooks.session.create.after).toBe(markFirstSignInHook);
    expect(auth.options.user.additionalFields).not.toHaveProperty("firstSignedInAt");
  });

  it("is written for a session the person opened, in its own transaction", async () => {
    firstSignIn.mark.mockClear();
    await markFirstSignInHook(session(), null);
    expect(firstSignIn.mark).toHaveBeenCalledOnce();
    const [tx, userId, at] = firstSignIn.mark.mock.calls[0];
    expect(tx).toBe(firstSignIn.tx);
    expect(userId).toBe(MARIA);
    expect(at).toBeInstanceOf(Date);
    // A session that names no one behind it counts too.
    await markFirstSignInHook(session({ impersonatedBy: null }), null);
    expect(firstSignIn.mark).toHaveBeenCalledTimes(2);
  });

  it("isn't written for a session someone else opened as them", async () => {
    firstSignIn.mark.mockClear();
    await markFirstSignInHook(
      session({ impersonatedBy: "9a1c2b3d-0000-4000-8000-000000000001" }),
      null
    );
    expect(firstSignIn.mark).not.toHaveBeenCalled();
  });

  it("never fails the sign-in: a failed write is logged by login id", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    firstSignIn.mark.mockRejectedValueOnce(new Error("connection lost"));
    try {
      await expect(markFirstSignInHook(session(), null)).resolves.toBeUndefined();
      expect(logged).toHaveBeenCalledOnce();
      expect(String(logged.mock.calls[0][0])).toContain(MARIA);
    } finally {
      logged.mockRestore();
    }
  });
});

describe("provenEmail", () => {
  it("reads an email code's address, lowercased", () => {
    expect(provenEmail({ path: "/sign-in/email-otp", body: { email: "Maria@Example.com" } })).toBe(
      "maria@example.com"
    );
    expect(
      provenEmail({ path: "/email-otp/verify-email", body: { email: "maria@example.com" } })
    ).toBe("maria@example.com");
  });

  it("is null for a link, which proves nothing now, and when there's no address", () => {
    expect(provenEmail({ path: "/verify-email" })).toBeNull();
    expect(provenEmail({ path: "/verify-email", body: { email: "maria@example.com" } })).toBeNull();
    expect(provenEmail({ path: "/email-otp/verify-email", body: {} })).toBeNull();
    expect(provenEmail({ path: "/email-otp/verify-email" })).toBeNull();
  });
});

describe("confirmedFromOutside", () => {
  it("counts every email-code sign-in, as Better Auth does", () => {
    expect(confirmedFromOutside("/sign-in/email-otp", "maria@example.com", null)).toBe(true);
    expect(
      confirmedFromOutside("/sign-in/email-otp", "maria@example.com", "maria@example.com")
    ).toBe(true);
  });

  it("leaves a confirm code typed while signed in as that account (the booking's email step)", () => {
    expect(
      confirmedFromOutside("/email-otp/verify-email", "maria@example.com", "Maria@Example.com")
    ).toBe(false);
  });

  it("counts a code used while signed out, or signed in as someone else", () => {
    expect(confirmedFromOutside("/email-otp/verify-email", "maria@example.com", null)).toBe(true);
    expect(confirmedFromOutside("/email-otp/verify-email", "maria@example.com", undefined)).toBe(
      true
    );
    expect(
      confirmedFromOutside("/email-otp/verify-email", "maria@example.com", "sam@example.com")
    ).toBe(true);
  });

  it("counts a link (its second guard: every link is refused before this)", () => {
    const proven = provenEmail({ path: "/verify-email" });
    expect(confirmedFromOutside("/verify-email", proven, "maria@example.com")).toBe(true);
  });
});

describe("confirming an email by code, never by a link", () => {
  const post = (path: string, body: object) =>
    auth.handler(
      new Request(new URL(`/api/auth${path}`, auth.options.baseURL), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    );

  it("the public 'send the confirm link again' is off over HTTP", async () => {
    expect(auth.options.disabledPaths).toContain("/send-verification-email");
    expect((await post("/send-verification-email", { email: "maria@example.com" })).status).toBe(
      404
    );
  });

  it("no link after a password sign-up, and a code keeps the session it's typed in", () => {
    expect(auth.options.emailVerification.sendOnSignUp).toBe(false);
    expect(auth.options.emailVerification.autoSignInAfterVerification).toBe(false);
  });

  it("nothing can send a confirm link: there's no sendVerificationEmail", () => {
    expect(auth.options.emailVerification).not.toHaveProperty("sendVerificationEmail");
  });

  it("an old email link lands on the code step when signed in, else on sign-in", () => {
    expect(oldEmailLinkTarget(true)).toBe("/profile/settings?confirm=code");
    expect(oldEmailLinkTarget(false)).toBe("/sign-in");
  });

  it("signedInAs compares the addresses lowercased and trimmed", () => {
    expect(signedInAs("Maria@Example.com", " maria@example.com ")).toBe(true);
    expect(signedInAs("maria@example.com", "sam@example.com")).toBe(false);
    expect(signedInAs(null, "maria@example.com")).toBe(false);
    expect(signedInAs(undefined, "maria@example.com")).toBe(false);
    expect(signedInAs("maria@example.com", undefined)).toBe(false);
    expect(signedInAs("", "")).toBe(false);
  });
});

describe("the email change, by code", () => {
  const plugin = auth.options.plugins.find((p) => p.id === "email-otp") as unknown as {
    options: { changeEmail?: { enabled?: boolean; verifyCurrentEmail?: boolean } };
  };

  it("the link flow is off: over HTTP, and on the server", async () => {
    expect(auth.options.disabledPaths).toContain("/change-email");
    const response = await auth.handler(
      new Request(new URL("/api/auth/change-email", auth.options.baseURL), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ newEmail: "new@example.com" }),
      })
    );
    expect(response.status).toBe(404);
    // auth.api.changeEmail answers CHANGE_EMAIL_DISABLED without this.
    expect(auth.options.user).not.toHaveProperty("changeEmail");
  });

  it("the code flow is on, with the current address's code asked for by the app's own hook", () => {
    const disabled = new Set(auth.options.disabledPaths);
    expect(disabled.has("/email-otp/request-email-change")).toBe(false);
    expect(disabled.has("/email-otp/change-email")).toBe(false);
    expect(plugin.options.changeEmail).toEqual({ enabled: true, verifyCurrentEmail: false });
  });

  it("the plugin's password reset by code stays off", () => {
    for (const path of [
      "/email-otp/request-password-reset",
      "/forget-password/email-otp",
      "/email-otp/reset-password",
    ]) {
      expect(auth.options.disabledPaths).toContain(path);
    }
  });

  it("has room for the approval code's tries, and no more", () => {
    const rules = auth.options.rateLimit.customRules;
    expect(rules["/email-otp/request-email-change"]).toEqual({ window: 600, max: 5 });
    expect(rules["/email-otp/change-email"]).toEqual({ window: 600, max: 5 });
  });
});

describe("the account emails sent for email proof", () => {
  it("the code email says what the code is for, and other kinds aren't sent", async () => {
    const plugin = auth.options.plugins.find((p) => p.id === "email-otp") as unknown as {
      options: {
        sendVerificationOTP: (data: { email: string; otp: string; type: string }) => Promise<void>;
      };
    };
    const send = (type: string, email = "maria@example.com") =>
      plugin.options.sendVerificationOTP({ email, otp: "482913", type });
    sendNow.mockClear();
    await send("sign-in");
    await send("email-verification");
    await send("change-email", "maria.new@example.com");
    await send("forget-password");
    const sent = sendNow.mock.calls.map(
      ([m]) =>
        m as { template: string; to: { address: string }; data: { purpose: string; code: string } }
    );
    expect(sent.map((m) => m.template)).toEqual([
      "auth.sign_in_code",
      "auth.sign_in_code",
      "auth.sign_in_code",
    ]);
    expect(sent.map((m) => m.data.purpose)).toEqual(["sign-in", "confirm-email", "change-email"]);
    expect(sent[2]).toMatchObject({
      to: { address: "maria.new@example.com" },
      data: { code: "482913", purpose: "change-email" },
    });
  });
});

describe("the iPhone app's origin (docs/MOBILE.md)", () => {
  it("trusts the app's scheme, which the app sends as its Origin", () => {
    expect(auth.options.trustedOrigins).toContain("kosyachts://");
  });

  it("spots any request asking to be sent to the app afterwards", () => {
    for (const url of [
      "kosyachts://reset",
      "KOSYACHTS://reset",
      "kosyachts:reset",
      "kosyachts://",
    ]) {
      expect(redirectsToMobileApp({ body: { redirectTo: url } })).toBe(true);
    }
    expect(redirectsToMobileApp({ body: { callbackURL: "kosyachts://x" } })).toBe(true);
    expect(redirectsToMobileApp({ query: { callbackURL: "kosyachts://x" } })).toBe(true);
    expect(redirectsToMobileApp({ body: { errorCallbackURL: "kosyachts://x" } })).toBe(true);
    expect(redirectsToMobileApp({ body: { newUserCallbackURL: "kosyachts://x" } })).toBe(true);
  });

  it("knows the app's requests by their Origin, read as its scheme", () => {
    for (const origin of ["kosyachts://", "KOSYACHTS://", "kosyachts:"]) {
      expect(fromMobileApp(new Headers({ origin }))).toBe(true);
    }
    for (const origin of ["https://kosyachts.com", "https://www.kosyachts.com", "kosyachts"]) {
      expect(fromMobileApp(new Headers({ origin }))).toBe(false);
    }
    expect(fromMobileApp(new Headers())).toBe(false);
    expect(fromMobileApp(undefined)).toBe(false);
  });

  it("leaves the website's own redirects alone", () => {
    for (const url of [
      "/reset-password",
      "http://localhost:3000/reset-password",
      "https://kosyachts.com/profile",
      "https://kosyachts.com/?next=kosyachts://x",
    ]) {
      expect(redirectsToMobileApp({ body: { redirectTo: url, callbackURL: url } })).toBe(false);
    }
    expect(
      redirectsToMobileApp({ body: { email: "maria@example.com", password: "kosyachts:1" } })
    ).toBe(false);
    expect(redirectsToMobileApp({})).toBe(false);
  });

  // Both are refused before the account is read: the database here is a stub that would throw.
  // auth.api runs the same hooks as the browser's requests, minus the router's rate limiter.
  it("refuses a password reset asked to land on the app", async () => {
    sendNow.mockClear();
    await expect(
      auth.api.requestPasswordReset({
        body: { email: "maria@example.com", redirectTo: "kosyachts://reset" },
      })
    ).rejects.toMatchObject({ statusCode: 403, body: { code: "INVALID_REDIRECT_URL" } });
    expect(sendNow).not.toHaveBeenCalled();
  });

  it("refuses a reset link that would hand its token to the app", async () => {
    await expect(
      auth.api.requestPasswordResetCallback({
        params: { token: "some-token" },
        query: { callbackURL: "kosyachts://reset" },
      })
    ).rejects.toMatchObject({ statusCode: 403, body: { code: "INVALID_REDIRECT_URL" } });
  });
});
