import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { renderSampleEmail } from "@/features/messaging/sample-email";
import { sendTestCopyFlow } from "@/features/messaging/test-copy.flow";
import { parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { checkRateLimit, TEN_MINUTES } from "@/shared/lib/utils/rate-limit";
import { emailSchema } from "@/shared/lib/validation/common";
import {
  automatedEmails,
  emailBySlug,
  type AutomatedEmail,
  type AutomatedEmailGroup,
} from "./domain/automated-emails";

/** Settings > Automated emails (settings:view): the list, one email with sample details, and a test copy. */

export async function listAutomatedEmails(): Promise<AutomatedEmailGroup[]> {
  await assertCan({ settings: ["view"] });
  return automatedEmails(await getPolicy(db));
}

export interface AutomatedEmailPreview extends AutomatedEmail {
  to: string;
  from: string;
  subject: string;
  previewText: string;
  html: string;
}

/** The email at an address (emailSlug), or null. */
export async function getAutomatedEmail(slug: string): Promise<AutomatedEmailPreview | null> {
  await assertCan({ settings: ["view"] });
  const email = emailBySlug(slug, await getPolicy(db));
  if (!email) return null;
  const { from, subject, previewText, html } = renderSampleEmail(email.template);
  return { ...email, from, subject, previewText, html };
}

const testSchema = z.object({ slug: z.string().max(100), to: emailSchema });

/** Tests one person may send in ten minutes: enough to go through the list. */
const TESTS = { limit: 30, windowMs: TEN_MINUTES };

export async function sendAutomatedEmailTest(input: { slug: string; to: string }): Promise<void> {
  const me = await assertCan({ settings: ["view"] });
  const { slug, to } = parseOrThrow(testSchema, input);
  const email = emailBySlug(slug, await getPolicy(db));
  if (!email) throw new UserFacingError("That email doesn't exist anymore.");
  if (!checkRateLimit(`email-test:${me.id}`, TESTS).allowed) {
    throw new UserFacingError("Too many test emails. Try again in a few minutes.", 409);
  }
  await sendTestCopyFlow({ template: email.template, to });
}
