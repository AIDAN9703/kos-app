import { describe, expect, it } from "vitest";
import { renderSampleEmail } from "@/features/messaging/sample-email";
import type { TemplateName } from "@/features/messaging/templates";
import { SAMPLES } from "@/features/messaging/templates/samples";
import { automatedEmails, emailBySlug, emailSlug, NOT_LISTED } from "./automated-emails";

const TIMES = { balanceReminderDays: 3 };
const listed = automatedEmails(TIMES).flatMap((group) => group.emails);

describe("the automated emails", () => {
  it("list every email the app sends by itself, once", () => {
    const every = Object.keys(SAMPLES) as TemplateName[];
    expect([...listed.map((e) => e.template), ...NOT_LISTED].sort()).toEqual(every.sort());
  });

  it("each have a page of their own that finds them again", () => {
    for (const email of listed) {
      expect(emailBySlug(emailSlug(email.template), TIMES)).toMatchObject(email);
    }
    expect(new Set(listed.map((e) => emailSlug(e.template))).size).toBe(listed.length);
    expect(emailBySlug("auth-sign-in-code", TIMES)).toBeNull();
    expect(emailBySlug("nothing", TIMES)).toBeNull();
  });

  it("say when the balance reminder goes, by the business rule", () => {
    const sent = (days: number) =>
      emailBySlug("guest-balance-reminder", { balanceReminderDays: days })?.sent;
    expect(sent(3)).toBe("3 days before the balance is due");
    expect(sent(1)).toBe("1 day before the balance is due");
  });

  it("render with sample details, and no link to the samples' made-up site", () => {
    for (const { template } of listed) {
      const email = renderSampleEmail(template);
      expect(email.subject, template).not.toBe("");
      expect(email.html, template).toContain("<html");
      expect(email.html + email.text, template).not.toContain("kos.test");
    }
  });
});
