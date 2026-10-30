import { describe, expect, it, vi } from "vitest";

// The config only touches the database inside its hooks; nothing here reaches them.
vi.mock("@/database/client", () => ({ db: {}, pool: {} }));

const { auth, confirmedFromOutside, provenEmail } = await import("./auth");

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

/** A confirm link's token as Better Auth makes it: a JWT whose payload carries the email. */
function tokenFor(email: string): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256" })}.${part({ email, iat: 1 })}.signature`;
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

  it("reads a confirm link's address from its token", () => {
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

  it("leaves a code or link used while signed in as that account (the booking's email step)", () => {
    expect(
      confirmedFromOutside("/email-otp/verify-email", "maria@example.com", "maria@example.com")
    ).toBe(false);
    expect(confirmedFromOutside("/verify-email", "maria@example.com", "Maria@Example.com")).toBe(
      false
    );
  });

  it("counts a code or link used while signed out, or signed in as someone else", () => {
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
