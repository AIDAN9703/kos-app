import { readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decideMaintenance,
  MAINTENANCE_CODE,
  maintenanceResponse,
  readMaintenanceFlags,
  type MaintenanceFlags,
} from "./maintenance";

/**
 * The maintenance switch (docs/APP-STATE.md 16.2): deny by default, except
 * static files and the Stripe webhook, which has a switch of its own.
 */
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

const OFF: MaintenanceFlags = { maintenance: false, webhooks: false };
const ON: MaintenanceFlags = { maintenance: true, webhooks: false };
const ON_WITH_WEBHOOKS: MaintenanceFlags = { maintenance: true, webhooks: true };
const WEBHOOKS_ONLY: MaintenanceFlags = { maintenance: false, webhooks: true };

const ALLOW = { refuse: false };
const REFUSE_JSON = { refuse: true, answer: "json" };
const REFUSE_PAGE = { refuse: true, answer: "page" };

/** 16.2's list for this app, each with the method it is called with. */
const API_CALLS: [method: string, path: string][] = [
  // /api/auth/*
  ["POST", "/api/auth/sign-in/email"],
  ["POST", "/api/auth/sign-up/email"],
  ["POST", "/api/auth/email-otp/send-verification-otp"],
  ["GET", "/api/auth/get-session"],
  ["GET", "/api/auth/callback/google"],
  // /api/cron/[job]: the five jobs in vercel.json
  ["GET", "/api/cron/tick"],
  ["GET", "/api/cron/daily"],
  ["GET", "/api/cron/calendar-sync"],
  ["GET", "/api/cron/marketing-sync"],
  ["GET", "/api/cron/owner-payouts"],
  // The other senders. A 503 makes Resend try again
  ["POST", "/api/webhook/resend"],
  ["POST", "/api/webhook/twilio"],
  ["POST", "/api/webhook/twilio/status"],
  ["POST", "/api/inbound-email"],
  ["POST", "/api/upload"],
  // /api/chat/*
  ["POST", "/api/chat/live"],
  ["POST", "/api/chat/rows"],
  // /api/v1/*: the phone app
  ["GET", "/api/v1/me"],
  ["PATCH", "/api/v1/me"],
  ["GET", "/api/v1/boats"],
  ["GET", "/api/v1/boats/7f0c9a1e-0000-4000-8000-000000000000"],
  // /api/admin/*
  ["POST", "/api/admin/assistant"],
  ["GET", "/api/admin/boats/list"],
  ["GET", "/api/admin/boats/7f0c9a1e-0000-4000-8000-000000000000"],
  ["GET", "/api/admin/notifications"],
  ["GET", "/api/admin/search"],
  ["GET", "/api/brokers/search"],
  ["POST", "/api/stripe/portal"],
  // Not on the list, refused all the same
  ["GET", "/api/boats/7f0c9a1e-0000-4000-8000-000000000000/availability"],
  ["GET", "/api/boats/7f0c9a1e-0000-4000-8000-000000000000/calendar"],
  ["GET", "/api/boats/7f0c9a1e-0000-4000-8000-000000000000/insurance"],
  ["GET", "/api/calendar/feed.ics"],
  ["GET", "/api/no-such-route"],
  ["GET", "/api"],
];

/** Pages, and what a page is sent: a server action is a POST to the page it's on. */
const PAGE_CALLS: [method: string, path: string][] = [
  ["GET", "/"],
  ["GET", "/boats/search"],
  ["GET", "/boats/7f0c9a1e-0000-4000-8000-000000000000"],
  ["GET", "/sign-in"],
  ["GET", "/admin"],
  ["GET", "/owner"],
  ["GET", "/profile"],
  ["GET", "/brokers"],
  ["GET", "/no-such-page"],
  ["HEAD", "/"],
  // Server actions; the last two are where a checkout starts
  ["POST", "/"],
  ["POST", "/admin/trips/7f0c9a1e-0000-4000-8000-000000000000"],
  ["POST", "/bookings/7f0c9a1e-0000-4000-8000-000000000000/details"],
  ["POST", "/profile/trips/7f0c9a1e-0000-4000-8000-000000000000"],
  // Routes among the pages: they read the database
  ["GET", "/server-sitemap-boats.xml"],
  ["GET", "/admin/money/export"],
  ["GET", "/owner/earnings/statement"],
];

const STATIC_FILES = [
  "/_next/static/chunks/main-app.js",
  "/_next/static/css/app.css",
  "/_next/static/media/figtree.woff2",
  "/_next/image",
  "/favicon.ico",
  "/icon.png",
  "/apple-icon.png",
  "/robots.txt",
  "/sitemap.xml",
  "/sitemap-0.xml",
  "/images/boats/aerial4.jpg",
  "/icons/logo.png",
  "/clients/king.JPG",
];

describe("readMaintenanceFlags", () => {
  it("is off when the variables aren't set", () => {
    expect(readMaintenanceFlags({})).toEqual(OFF);
  });

  it("reads each switch by itself", () => {
    expect(readMaintenanceFlags({ MAINTENANCE: "1" })).toEqual(ON);
    expect(readMaintenanceFlags({ MAINTENANCE_WEBHOOKS: "1" })).toEqual(WEBHOOKS_ONLY);
    expect(readMaintenanceFlags({ MAINTENANCE: "1", MAINTENANCE_WEBHOOKS: "1" })).toEqual(
      ON_WITH_WEBHOOKS
    );
  });

  it("takes 1 with stray spaces or a newline around it", () => {
    expect(readMaintenanceFlags({ MAINTENANCE: " 1\n" }).maintenance).toBe(true);
  });

  it.each(["", "0", "true", "on", "yes", "11"])("is off for %j", (value) => {
    expect(readMaintenanceFlags({ MAINTENANCE: value, MAINTENANCE_WEBHOOKS: value })).toEqual(OFF);
  });
});

/** The calls among `calls` that these switches refuse, as "METHOD /path". */
function refused(calls: [method: string, path: string][], flags: MaintenanceFlags): string[] {
  return calls
    .filter(([method, path]) => decideMaintenance(path, method, flags).refuse)
    .map(([method, path]) => `${method} ${path}`);
}

describe("decideMaintenance, both switches off", () => {
  it("refuses nothing", () => {
    expect(refused([...API_CALLS, ...PAGE_CALLS, ["POST", "/api/webhook/stripe"]], OFF)).toEqual(
      []
    );
    expect(
      refused(
        STATIC_FILES.map((path) => ["GET", path]),
        OFF
      )
    ).toEqual([]);
  });
});

describe("decideMaintenance, MAINTENANCE=1", () => {
  it.each(API_CALLS)("refuses %s %s with JSON", (method, path) => {
    expect(decideMaintenance(path, method, ON)).toEqual(REFUSE_JSON);
  });

  it.each(PAGE_CALLS)("refuses %s %s with the page", (method, path) => {
    expect(decideMaintenance(path, method, ON)).toEqual(REFUSE_PAGE);
  });

  it.each(STATIC_FILES)("still serves %s", (path) => {
    expect(decideMaintenance(path, "GET", ON)).toEqual(ALLOW);
    expect(decideMaintenance(path, "HEAD", ON)).toEqual(ALLOW);
  });

  it("refuses a POST to any of them: a static file is only read", () => {
    const posts = STATIC_FILES.map((path): [string, string] => ["POST", path]);
    expect(refused(posts, ON)).toHaveLength(posts.length);
  });

  it.each([
    "/images",
    "/imagesx/a.jpg",
    "/icons",
    "/_next/data/build/index.json",
    "/_next/imagex",
    "/favicon.ico/x",
    "/robots.txt.bak",
    "/sitemap-boats.xml",
    "/boats/photo.jpg",
    "/profile/trips/receipt.png",
  ])("refuses %s, which only looks like a static file", (path) => {
    expect(decideMaintenance(path, "GET", ON).refuse).toBe(true);
  });

  it("leaves the Stripe webhook open: payments in flight must land", () => {
    expect(decideMaintenance("/api/webhook/stripe", "POST", ON)).toEqual(ALLOW);
  });

  it.each([
    "/api/webhook/stripe/",
    "/api/webhook/stripe/x",
    "/api/webhook/stripes",
    "/api/webhook",
  ])("refuses %s: only the Stripe webhook's own path stays open", (path) => {
    expect(decideMaintenance(path, "POST", ON)).toEqual(REFUSE_JSON);
  });
});

describe("decideMaintenance, MAINTENANCE=1 and MAINTENANCE_WEBHOOKS=1", () => {
  it("refuses the Stripe webhook too", () => {
    expect(decideMaintenance("/api/webhook/stripe", "POST", ON_WITH_WEBHOOKS)).toEqual(REFUSE_JSON);
  });

  it("changes nothing else: the rest is refused, static files are served", () => {
    const calls = [...API_CALLS, ...PAGE_CALLS];
    expect(refused(calls, ON_WITH_WEBHOOKS)).toHaveLength(calls.length);
    expect(
      refused(
        STATIC_FILES.map((path) => ["GET", path]),
        ON_WITH_WEBHOOKS
      )
    ).toEqual([]);
  });
});

describe("decideMaintenance, MAINTENANCE_WEBHOOKS=1 by itself", () => {
  it("refuses the Stripe webhook", () => {
    expect(decideMaintenance("/api/webhook/stripe", "POST", WEBHOOKS_ONLY)).toEqual(REFUSE_JSON);
  });

  it("refuses nothing else: the site stays open", () => {
    expect(refused([...API_CALLS, ...PAGE_CALLS], WEBHOOKS_ONLY)).toEqual([]);
  });
});

describe("the static files this app has", () => {
  /** Every file under public/ as the browser asks for it (a dotfile is nobody's to fetch). */
  const PUBLIC = join(ROOT, "public");
  const publicFiles = readdirSync(PUBLIC, { recursive: true, encoding: "utf8" })
    .filter((file) => statSync(join(PUBLIC, file)).isFile() && !basename(file).startsWith("."))
    .map((file) => `/${file}`);
  /** app/'s icon files, which Next serves from the site's root. */
  const appIcons = readdirSync(join(ROOT, "app"))
    .filter((name) => /^(favicon|icon|apple-icon)\./.test(name))
    .map((name) => `/${name}`);

  it("finds them", () => {
    expect(publicFiles.length).toBeGreaterThan(50);
    expect(appIcons).toEqual(expect.arrayContaining(["/favicon.ico", "/icon.png"]));
  });

  it("serves every one of them under MAINTENANCE=1", () => {
    const refused = [...publicFiles, ...appIcons].filter(
      (path) => decideMaintenance(path, "GET", ON).refuse
    );
    expect(refused).toEqual([]);
  });
});

describe("maintenanceResponse", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const request = (path: string, method = "GET") =>
    new Request(`https://www.kosyachts.com${path}`, { method });

  it("is null with both switches off", () => {
    vi.stubEnv("MAINTENANCE", "");
    vi.stubEnv("MAINTENANCE_WEBHOOKS", "");
    expect(maintenanceResponse(request("/"))).toBeNull();
    expect(maintenanceResponse(request("/api/v1/me"))).toBeNull();
    expect(maintenanceResponse(request("/api/webhook/stripe", "POST"))).toBeNull();
  });

  it("reads the environment on every call, not once", () => {
    vi.stubEnv("MAINTENANCE", "");
    expect(maintenanceResponse(request("/"))).toBeNull();
    vi.stubEnv("MAINTENANCE", "1");
    expect(maintenanceResponse(request("/"))?.status).toBe(503);
    vi.stubEnv("MAINTENANCE", "");
    expect(maintenanceResponse(request("/"))).toBeNull();
  });

  it("answers /api with a 503 and JSON that carries the code", async () => {
    vi.stubEnv("MAINTENANCE", "1");
    const response = maintenanceResponse(request("/api/v1/me?x=1"));
    expect(response?.status).toBe(503);
    expect(response?.headers.get("content-type")).toMatch(/^application\/json/);
    expect(response?.headers.get("retry-after")).toBe("300");
    expect(response?.headers.get("cache-control")).toBe("no-store");
    expect(await response?.json()).toEqual({
      success: false,
      error: "KOS Yachts is down for a short while. Please try again in a few minutes.",
      code: MAINTENANCE_CODE,
    });
    expect(MAINTENANCE_CODE).toBe("MAINTENANCE");
  });

  it("answers a page with a 503 and a page that needs nothing else", async () => {
    vi.stubEnv("MAINTENANCE", "1");
    const response = maintenanceResponse(request("/boats/search?guests=8"));
    expect(response?.status).toBe(503);
    expect(response?.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(response?.headers.get("retry-after")).toBe("300");
    expect(response?.headers.get("cache-control")).toBe("no-store");
    const html = (await response?.text()) ?? "";
    expect(html).toContain("<title>Back shortly | KOS Yachts</title>");
    expect(html).toContain("KOS Yachts");
    // No stylesheet, script, image, font or link to fetch.
    expect(html).not.toMatch(/<(link|script|img|iframe)\b|\bsrc=|\bhref=|url\(|@import|https?:/i);
  });

  it("answers a server action's POST with the page too", () => {
    vi.stubEnv("MAINTENANCE", "1");
    const response = maintenanceResponse(request("/profile/trips/abc", "POST"));
    expect(response?.status).toBe(503);
    expect(response?.headers.get("content-type")).toBe("text/html; charset=utf-8");
  });

  it("sends a HEAD the headers and no body", async () => {
    vi.stubEnv("MAINTENANCE", "1");
    const response = maintenanceResponse(request("/", "HEAD"));
    expect(response?.status).toBe(503);
    expect(await response?.text()).toBe("");
  });

  it("lets static files and the Stripe webhook through under MAINTENANCE=1", () => {
    vi.stubEnv("MAINTENANCE", "1");
    expect(maintenanceResponse(request("/icons/logo.png"))).toBeNull();
    expect(maintenanceResponse(request("/_next/static/chunks/main-app.js"))).toBeNull();
    expect(maintenanceResponse(request("/api/webhook/stripe", "POST"))).toBeNull();
  });

  it("closes the Stripe webhook with MAINTENANCE_WEBHOOKS=1", async () => {
    vi.stubEnv("MAINTENANCE", "1");
    vi.stubEnv("MAINTENANCE_WEBHOOKS", "1");
    const response = maintenanceResponse(request("/api/webhook/stripe", "POST"));
    expect(response?.status).toBe(503);
    expect((await response?.json()).code).toBe("MAINTENANCE");
  });
});
