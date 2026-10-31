import { createEmailVerificationToken } from "better-auth/api";
import { describe, expect, it, vi } from "vitest";

// The config only touches the database inside its hooks; nothing here reaches them.
vi.mock("@/database/client", () => ({ db: {}, pool: {} }));
// Account emails: record what would go out instead of sending it.
const sendNow = vi.hoisted(() => vi.fn(async (_message: unknown) => true));
vi.mock("@/features/messaging/send", () => ({ sendNow }));
vi.mock("@vercel/functions", () => ({ waitUntil: (work: Promise<unknown>) => work }));

const { auth, confirmedFromOutside, plainConfirmLinkTarget, provenEmail, signedInAs } =
  await import("./auth");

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

/** An email-change link's token as Better Auth makes it: a JWT whose payload carries the account's email and the new one. */
function tokenFor(email: string): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256" })}.${part({ email, updateTo: "new@example.com", iat: 1 })}.signature`;
}

describe("provenEmail", () => {
  it("reads an email code's address, lowercased", () => {
    expect(provenEmail({ path: "/sign-in/email-otp", body: { email: "Maria@Example.com" } })).toBe(
      "maria@example.com"
    );
    expect(
      provenEmail({ path: "/email-otp/verify-email", body: { email: "maria@example.com" } })
    ).toBe("maria@example.com");
  });

  it("reads the account's address from an email-change link's token", () => {
    expect(
      provenEmail({ path: "/verify-email", query: { token: tokenFor("Maria@example.com") } })
    ).toBe("maria@example.com");
  });

  it("is null when there's no address to read", () => {
    expect(provenEmail({ path: "/verify-email", query: {} })).toBeNull();
    expect(provenEmail({ path: "/verify-email", query: { token: "not-a-token" } })).toBeNull();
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

  it("leaves a code or email-change link used while signed in as that account (the booking's email step)", () => {
    expect(
      confirmedFromOutside("/email-otp/verify-email", "maria@example.com", "maria@example.com")
    ).toBe(false);
    expect(confirmedFromOutside("/verify-email", "maria@example.com", "Maria@Example.com")).toBe(
      false
    );
  });

  it("counts a code or email-change link used while signed out, or signed in as someone else", () => {
    expect(confirmedFromOutside("/verify-email", "maria@example.com", null)).toBe(true);
    expect(confirmedFromOutside("/verify-email", "maria@example.com", undefined)).toBe(true);
    expect(
      confirmedFromOutside("/email-otp/verify-email", "maria@example.com", "sam@example.com")
    ).toBe(true);
  });

  it("counts it when the proven address can't be read", () => {
    expect(confirmedFromOutside("/verify-email", null, "maria@example.com")).toBe(true);
  });
});

describe("confirming an email by code, never by a link", () => {
  it("the public 'send the confirm link again' is off over HTTP", async () => {
    expect(auth.options.disabledPaths).toContain("/send-verification-email");
    const response = await auth.handler(
      new Request(new URL("/api/auth/send-verification-email", auth.options.baseURL), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "maria@example.com" }),
      })
    );
    expect(response.status).toBe(404);
  });

  it("no link after a password sign-up, and a code keeps the session it's typed in", () => {
    expect(auth.options.emailVerification.sendOnSignUp).toBe(false);
    expect(auth.options.emailVerification.autoSignInAfterVerification).toBe(false);
  });

  it("an old plain link lands on the code step when signed in, else on sign-in", () => {
    expect(plainConfirmLinkTarget(true)).toBe("/profile/settings?confirm=code");
    expect(plainConfirmLinkTarget(false)).toBe("/sign-in");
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

describe("the account emails sent for email proof", () => {
  const user = {
    id: "user-1",
    email: "pat.new@example.com",
    name: "Pat Lee",
    firstName: "Pat",
    emailVerified: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const sendLink = auth.options.emailVerification.sendVerificationEmail;
  const secret = "auth-test-secret-auth-test-secret-0123";

  it("a plain confirm link is never sent", async () => {
    sendNow.mockClear();
    const token = await createEmailVerificationToken(secret, user.email);
    await sendLink({ user, url: `https://kos.test/api/auth/verify-email?token=${token}`, token });
    expect(sendNow).not.toHaveBeenCalled();
  });

  it("the email change's link to the new address is sent, in its own wording", async () => {
    sendNow.mockClear();
    const token = await createEmailVerificationToken(secret, "pat@example.com", user.email, 3600, {
      requestType: "change-email-verification",
    });
    const url = `https://kos.test/api/auth/verify-email?token=${token}`;
    await sendLink({ user, url, token });
    expect(sendNow).toHaveBeenCalledTimes(1);
    expect(sendNow.mock.calls[0]![0]).toMatchObject({
      template: "auth.verify_email",
      to: { address: "pat.new@example.com" },
      data: { name: "Pat", url },
    });
  });

  it("the code email says what the code is for, and other kinds aren't sent", async () => {
    const plugin = auth.options.plugins.find((p) => p.id === "email-otp") as unknown as {
      options: {
        sendVerificationOTP: (data: { email: string; otp: string; type: string }) => Promise<void>;
      };
    };
    const send = (type: string) =>
      plugin.options.sendVerificationOTP({ email: "maria@example.com", otp: "482913", type });
    sendNow.mockClear();
    await send("sign-in");
    await send("email-verification");
    await send("forget-password");
    expect(
      sendNow.mock.calls.map(([m]) => (m as { data: { purpose: string } }).data.purpose)
    ).toEqual(["sign-in", "confirm-email"]);
  });
});
