import { describe, expect, it } from "vitest";
import {
  accessAlert,
  accessWords,
  needsAccessAlert,
  oldAddressAlert,
  type AccessChange,
} from "./access-change";
import { renderEmail } from "./templates";

/**
 * The super admins' email about a change to a staff or broker login's
 * access: who did it, to whom, what changed, when, and the Workspace
 * members link, as a team alert with no amounts. On an email change the
 * old address gets its own copy, with no admin link.
 */

const LINK = "https://kos.test/admin/settings/members";

const change = (over: Partial<AccessChange> = {}): AccessChange => ({
  kind: "access",
  person: { id: "user-1", name: "Dana Reyes", email: "dana@example.com" },
  by: { name: "Robin Diaz", email: "robin@example.com" },
  before: ["admin"],
  after: ["ops"],
  // 3:05 PM in Miami.
  at: new Date("2026-12-22T20:05:00Z"),
  ...over,
});

const render = (c: AccessChange) => renderEmail("team.alert", accessAlert(c, LINK));

describe("accessWords", () => {
  it("names the level, Broker, both on an older login, or No access", () => {
    expect(accessWords(["admin", "superadmin"])).toBe("Super admin");
    expect(accessWords(["ops", "captain"])).toBe("Operations");
    expect(accessWords(["broker"])).toBe("Broker");
    expect(accessWords(["admin", "broker"])).toBe("Admin and Broker");
    expect(accessWords(["customer"])).toBe("No access");
    expect(accessWords([])).toBe("No access");
  });
});

describe("needsAccessAlert", () => {
  it("is every change to a staff or broker login", () => {
    for (const kind of ["invited", "invite_withdrawn", "deactivated", "reactivated", "deleted"]) {
      expect(needsAccessAlert(change({ kind: kind as AccessChange["kind"] })), kind).toBe(true);
    }
    // Broker on for a guest, a level taken away: one side is the team's.
    expect(needsAccessAlert(change({ before: ["customer"], after: ["broker"] }))).toBe(true);
    expect(needsAccessAlert(change({ before: ["finance"], after: [] }))).toBe(true);
  });

  it("isn't a guest's, captain's or crew's login, nor a save that changed nothing", () => {
    expect(needsAccessAlert(change({ kind: "deleted", before: ["customer"], after: [] }))).toBe(
      false
    );
    expect(
      needsAccessAlert(change({ kind: "deactivated", before: ["captain"], after: ["captain"] }))
    ).toBe(false);
    // The same level saved again (captain kept either way), and an old "superadmin" alone.
    expect(
      needsAccessAlert(change({ before: ["ops", "captain"], after: ["captain", "ops"] }))
    ).toBe(false);
    expect(
      needsAccessAlert(change({ before: ["admin", "superadmin"], after: ["superadmin", "admin"] }))
    ).toBe(false);
  });

  it("counts an email change only when the address really changed", () => {
    const email = { kind: "email" as const, before: ["admin" as const], after: ["admin" as const] };
    expect(needsAccessAlert(change({ ...email, newEmail: "dana.r@example.com" }))).toBe(true);
    expect(needsAccessAlert(change({ ...email, newEmail: " DANA@example.com " }))).toBe(false);
    expect(needsAccessAlert(change({ ...email, newEmail: null }))).toBe(false);
  });
});

describe("accessAlert", () => {
  it("says who did it, to whom, the level before and after, when, and links Workspace members", () => {
    const alert = accessAlert(change(), LINK);
    expect(alert).toMatchObject({
      kind: "access_changed",
      subject: "Access change: Dana Reyes changed from Admin to Operations",
      heading: "Robin Diaz changed Dana Reyes from Admin to Operations",
      link: LINK,
    });
    const { text, html, subject } = render(change());
    expect(subject).toBe(alert.subject);
    expect(text).toContain("Dana Reyes (dana@example.com)");
    expect(text).toContain("Admin → Operations");
    expect(text).toContain("Robin Diaz (robin@example.com)");
    expect(text).toContain("Tue, Dec 22 at 3:05 PM EST");
    expect(text).toContain(LINK);
    expect(text).toContain("Every super admin gets this email");
    expect(html).toContain("Open in admin");
    // No amounts, and no email change line on a level change.
    expect(text).not.toMatch(/\$\d/);
    expect(text).not.toContain("Signs in with");
  });

  it("words each kind of change", () => {
    const heading = (over: Partial<AccessChange>) => accessAlert(change(over), LINK).heading;
    const subject = (over: Partial<AccessChange>) => accessAlert(change(over), LINK).subject;
    expect(heading({ kind: "invited", before: [], after: ["admin", "superadmin"] })).toBe(
      "Robin Diaz invited Dana Reyes as Super admin"
    );
    expect(subject({ kind: "invited", before: [], after: ["broker"] })).toBe(
      "Access change: Dana Reyes invited as Broker"
    );
    expect(heading({ before: ["customer"], after: ["broker"] })).toBe(
      "Robin Diaz gave Dana Reyes Broker access"
    );
    expect(heading({ before: ["finance", "captain"], after: ["captain"] })).toBe(
      "Robin Diaz took away Dana Reyes's Finance access"
    );
    expect(heading({ kind: "invite_withdrawn", before: ["ops"], after: [] })).toBe(
      "Robin Diaz withdrew Dana Reyes's invite"
    );
    expect(heading({ kind: "deactivated", after: ["admin"] })).toBe(
      "Robin Diaz deactivated Dana Reyes"
    );
    expect(heading({ kind: "reactivated", after: ["admin"] })).toBe(
      "Robin Diaz reactivated Dana Reyes"
    );
    expect(heading({ kind: "deleted", before: ["broker"], after: [] })).toBe(
      "Robin Diaz deleted Dana Reyes's login"
    );
    // Deactivated: the access line is the level, unchanged.
    const { text } = render(change({ kind: "deactivated", after: ["admin"] }));
    expect(text).toContain("Access: Admin\n");
    expect(text).not.toContain("→ Admin");
  });

  it("shows the sign-in email before and after on an email change", () => {
    const c = change({ kind: "email", after: ["admin"], newEmail: "dana.r@example.com" });
    expect(accessAlert(c, LINK).subject).toBe("Access change: Dana Reyes's sign-in email changed");
    expect(render(c).text).toContain("dana@example.com → dana.r@example.com");
  });

  it("uses the email when there's no name", () => {
    const alert = accessAlert(
      change({ person: { id: "user-1", name: " ", email: "dana@example.com" } }),
      LINK
    );
    expect(alert.heading).toBe("Robin Diaz changed dana@example.com from Admin to Operations");
    expect(alert.lines[0]).toEqual({ label: "Person", value: "dana@example.com" });
  });
});

describe("oldAddressAlert", () => {
  it("tells the old address the new one, who and when, to call KOS, and has no admin link", () => {
    const c = change({ kind: "email", after: ["admin"], newEmail: "dana.r@example.com" });
    const alert = oldAddressAlert(c);
    expect(alert.link).toBeUndefined();
    const { subject, text, html } = renderEmail("team.alert", alert);
    expect(subject).toBe("Your KOS Yachts sign-in email was changed");
    expect(text).toContain("dana.r@example.com");
    expect(text).toContain("dana@example.com");
    expect(text).toContain("Robin Diaz");
    expect(text).not.toContain("robin@example.com");
    expect(text).toContain("Tue, Dec 22 at 3:05 PM EST");
    expect(text).toContain("call KOS Yachts right away at (305) 521-8877");
    expect(html).not.toContain("Open in admin");
    // It may reach a broker: KOS Yachts over the heading, not KOS admin.
    expect(html).toContain(">KOS Yachts</p>");
    expect(html).not.toContain("KOS admin");
  });
});
