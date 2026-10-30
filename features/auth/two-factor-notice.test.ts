import { describe, expect, it } from "vitest";

import { renderEmail, renderSms, type TemplateData } from "@/features/messaging/templates";

/**
 * The email an admin gets when their own two-factor changes (shared/lib/auth/auth.ts):
 * plain words, no code or secret in it, and a way to raise the alarm.
 */
const NOTICES: [string, TemplateData["auth.two_factor_notice"], RegExp][] = [
  ["turned on", { name: "Sam", change: "on" }, /Two-factor was turned on/],
  ["turned off", { name: "Sam", change: "off" }, /Two-factor was turned off/],
  ["new backup codes", { name: null, change: "backup_codes" }, /New backup codes were made/],
  [
    "locked for a while",
    { name: "Sam", change: "locked", lockedMinutes: 15 },
    /locked for 15 minutes/,
  ],
  [
    "locked until reset",
    { name: "Sam", change: "locked", lockedMinutes: null },
    /locked until the team resets your two-factor/,
  ],
];

describe("the two-factor notice", () => {
  it.each(NOTICES)("says what changed: %s", (_, data, says) => {
    const email = renderEmail("auth.two_factor_notice", data);
    const sms = renderSms("auth.two_factor_notice", data);
    expect(email.subject).toMatch(/ — KOS Yachts$/);
    expect(email.text).toMatch(says);
    expect(email.text).toContain(
      "Wasn't you? Someone may be signed in as you. Tell the team right away."
    );
    expect(sms).toMatch(says);
    // The body without the shared contact footer (its phone number).
    const body = email.text.replace(/^Questions\?.*$/m, "");
    for (const out of [email.subject, email.previewText, body, sms]) {
      expect(out).not.toMatch(/undefined|NaN|\bnull\b|\[object/);
      // Never a code or a secret: no runs of digits beyond the lock's minutes.
      expect(out).not.toMatch(/\d{3,}/);
    }
  });

  it("greets by name when there is one", () => {
    expect(renderEmail("auth.two_factor_notice", { name: "Sam", change: "on" }).text).toMatch(
      /Sam/
    );
  });
});
