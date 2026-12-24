import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toSessionUser } from "@/shared/lib/auth/session-user";
import { decideMaintenance } from "@/shared/lib/maintenance";

/**
 * The maintenance switch at the proxy (shared/lib/maintenance.ts): it answers
 * before any session is read, and no page or route is out of its reach. A
 * route the proxy's matcher skips has to ask for itself, first, in every
 * method it exports.
 */

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn(async () => null) }));
vi.mock("@/shared/lib/auth/auth", () => ({ auth: { api: { getSession } } }));

const { default: proxy, config } = await import("./proxy");

const ROOT = fileURLToPath(new URL("./", import.meta.url));

const request = (path: string, init?: { method?: string; headers?: Record<string, string> }) =>
  new NextRequest(`https://www.kosyachts.com${path}`, init);
const signedIn = { cookie: "better-auth.session_token=abc.def" };

afterEach(() => {
  vi.unstubAllEnvs();
  getSession.mockReset();
  getSession.mockImplementation(async () => null);
});

describe("proxy, MAINTENANCE=1", () => {
  it("answers a page 503 without reading the session or redirecting", async () => {
    vi.stubEnv("MAINTENANCE", "1");
    for (const path of ["/", "/admin", "/profile", "/owner", "/bookings"]) {
      const response = await proxy(request(path, { headers: signedIn }));
      expect(response.status, path).toBe(503);
      expect(response.headers.get("content-type"), path).toBe("text/html; charset=utf-8");
      expect(response.headers.get("location"), path).toBeNull();
    }
    expect(getSession).not.toHaveBeenCalled();
  });

  it("answers /api 503 with JSON, whoever asks", async () => {
    vi.stubEnv("MAINTENANCE", "1");
    for (const path of ["/api/admin/search", "/api/upload", "/api/cron/tick", "/api/v1/me"]) {
      const response = await proxy(request(path, { headers: signedIn }));
      expect(response.status, path).toBe(503);
      expect((await response.json()).code, path).toBe("MAINTENANCE");
    }
    expect(getSession).not.toHaveBeenCalled();
  });

  it("answers a server action's POST 503", async () => {
    vi.stubEnv("MAINTENANCE", "1");
    const response = await proxy(
      request("/profile/trips/abc", {
        method: "POST",
        headers: { ...signedIn, "next-action": "x" },
      })
    );
    expect(response.status).toBe(503);
  });

  it("lets a file in public/ through", async () => {
    vi.stubEnv("MAINTENANCE", "1");
    const response = await proxy(request("/icons/logo.png"));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
});

describe("proxy, switch off", () => {
  it("gates as it always did", async () => {
    vi.stubEnv("MAINTENANCE", "");
    const home = await proxy(request("/"));
    expect(home.headers.get("x-middleware-next")).toBe("1");

    const admin = await proxy(request("/admin"));
    expect(admin.status).toBe(307);
    expect(admin.headers.get("location")).toBe(
      "https://www.kosyachts.com/sign-in?callbackUrl=%2Fadmin"
    );

    const upload = await proxy(request("/api/upload", { method: "POST" }));
    expect(upload.status).toBe(401);
  });
});

describe("proxy, the unsubscribe link", () => {
  it("lets anyone through signed out: the page, and a mail app's one click", async () => {
    vi.stubEnv("MAINTENANCE", "");
    for (const [path, method] of [
      ["/unsubscribe/abc", "GET"],
      ["/unsubscribe/abc", "POST"],
      ["/api/unsubscribe/abc", "POST"],
    ]) {
      const response = await proxy(request(path, { method }));
      expect(response.headers.get("x-middleware-next"), `${method} ${path}`).toBe("1");
    }
    expect(getSession).not.toHaveBeenCalled();
  });
});

describe("proxy, the staff portal", () => {
  const row = { id: "u1", email: "someone@example.com", name: "Someone", emailVerified: true };
  /** Better Auth's session as the app's customSession builds it, for a login with these roles. */
  const signedInAs = (role: string) =>
    getSession.mockImplementation((async () => ({
      user: toSessionUser({ ...row, role }, false),
      session: { id: "s1" },
    })) as unknown as typeof getSession);

  it("lets staff (portal:admin: admins and super admins) into the admin pages and API", async () => {
    vi.stubEnv("MAINTENANCE", "");
    for (const role of ["admin", "admin,superadmin", "superadmin"]) {
      signedInAs(role);
      for (const path of ["/admin", "/admin/trips", "/api/admin/search"]) {
        const response = await proxy(request(path, { headers: signedIn }));
        expect(response.headers.get("x-middleware-next"), `${role} ${path}`).toBe("1");
      }
    }
  });

  it("sends each staff role at /admin to its own first page: Marketing to Marketing > Calendar", async () => {
    vi.stubEnv("MAINTENANCE", "");
    for (const role of ["ops", "finance"]) {
      signedInAs(role);
      for (const path of ["/admin", "/admin/trips", "/api/admin/search"]) {
        const response = await proxy(request(path, { headers: signedIn }));
        expect(response.headers.get("x-middleware-next"), `${role} ${path}`).toBe("1");
      }
    }
    signedInAs("marketing");
    const home = await proxy(request("/admin", { headers: signedIn }));
    expect(home.status).toBe(307);
    expect(home.headers.get("location")).toBe("https://www.kosyachts.com/admin/marketing/calendar");
    // Their own pages open as they are; others are each page's own "not part of your role".
    for (const path of [
      "/admin/marketing/campaigns",
      "/admin/marketing/blog",
      "/admin/marketing",
      "/admin/settings",
      "/admin/money",
    ]) {
      const response = await proxy(request(path, { headers: signedIn }));
      expect(response.headers.get("x-middleware-next"), path).toBe("1");
    }
  });

  it("lets a broker into the admin API only, and keeps everyone else out of both", async () => {
    vi.stubEnv("MAINTENANCE", "");
    signedInAs("broker");
    const api = await proxy(request("/api/admin/notifications", { headers: signedIn }));
    expect(api.headers.get("x-middleware-next")).toBe("1");
    const page = await proxy(request("/admin", { headers: signedIn }));
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toBe("https://www.kosyachts.com/403");
    for (const role of ["customer", "captain", "crew"]) {
      signedInAs(role);
      const refused = await proxy(request("/api/admin/search", { headers: signedIn }));
      expect(refused.status, role).toBe(403);
      const away = await proxy(request("/admin/money", { headers: signedIn }));
      expect(away.headers.get("location"), role).toBe("https://www.kosyachts.com/403");
    }
  });
});

describe("every page and route can be paused", () => {
  /** app/(root)/boats/[id]/page.tsx → /boats/x */
  function urlOf(file: string): string {
    const segments = file
      .split("/")
      .slice(1, -1)
      .filter((segment) => !/^\(.*\)$/.test(segment))
      .map((segment) =>
        segment.startsWith("[...") ? "x/y" : segment.startsWith("[") ? "x" : segment
      );
    return `/${segments.join("/")}`;
  }

  const files = readdirSync(join(ROOT, "app"), { recursive: true, encoding: "utf8" })
    .filter((file) => /(^|\/)(page|route)\.tsx?$/.test(file))
    .map((file) => `app/${file}`)
    .sort();
  const unseen = files.filter(
    (file) => !unstable_doesMiddlewareMatch({ config, url: urlOf(file) })
  );

  const METHODS = "GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS";
  /** A method exported in any way. */
  const EXPORTED = new RegExp(
    `^export (?:async function|function|const) (?:\\{|${METHODS}\\b)`,
    "gm"
  );
  /** A method whose first statement asks the switch. */
  const ASKS_FIRST = new RegExp(
    `^export async function (?:${METHODS})\\([^]*?\\) \\{\\n\\s*(?:` +
      `const down = maintenanceResponse\\(request\\);\\n\\s*if \\(down\\) return down;` +
      `|return maintenanceResponse\\(request\\) \\?\\?)`,
    "gm"
  );

  it("finds the app's pages and routes", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files).toContain("app/api/cron/[job]/route.ts");
  });

  it("refuses every one of them under MAINTENANCE=1, but the Stripe webhook", () => {
    const flags = { maintenance: true, webhooks: false };
    const open = files.filter((file) =>
      ["GET", "POST"].some((method) => !decideMaintenance(urlOf(file), method, flags).refuse)
    );
    expect(open).toEqual(["app/api/webhook/stripe/route.ts"]);
  });

  it("knows which routes the proxy never sees", () => {
    expect(unseen).toEqual([
      "app/api/auth/[...all]/route.ts",
      "app/api/boats/[id]/availability/route.ts",
      "app/api/boats/[id]/calendar/route.ts",
      "app/api/webhook/resend/route.ts",
      "app/api/webhook/stripe/route.ts",
      "app/api/webhook/twilio/route.ts",
      "app/api/webhook/twilio/status/route.ts",
    ]);
  });

  it.each(unseen)("%s asks the switch first, in every method", (file) => {
    const source = readFileSync(join(ROOT, file), "utf8");
    const exported = source.match(EXPORTED) ?? [];
    expect(exported.length).toBeGreaterThan(0);
    expect(source.match(ASKS_FIRST) ?? []).toHaveLength(exported.length);
  });

  // Next runs a server action for a POST to any address with no route of its
  // own, so the proxy has to be sent one wherever it is aimed.
  it.each([
    "/robots.txt-x",
    "/favicon.ico-x",
    "/api/auth-x",
    "/api/webhook/x",
    "/api/boats/x/calendar-x",
  ])("the proxy is sent a server action aimed at %s", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false);
    expect(unstable_doesMiddlewareMatch({ config, url, headers: { "next-action": "abc" } })).toBe(
      true
    );
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url,
        headers: { "content-type": "multipart/form-data; boundary=x" },
      })
    ).toBe(true);
    // The senders' own posts still skip it.
    for (const type of ["application/json", "application/x-www-form-urlencoded"]) {
      expect(unstable_doesMiddlewareMatch({ config, url, headers: { "content-type": type } })).toBe(
        false
      );
    }
  });
});
