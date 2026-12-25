import { randomUUID } from "node:crypto";
import { UserFacingError } from "@/shared/lib/errors";
import { deliverEmail } from "@/shared/lib/services/email-transport";
import { resolveDelivery } from "./deliver";
import { messagingEnv } from "./env";
import { renderSampleEmail } from "./sample-email";
import type { TemplateName } from "./templates";

/**
 * A test copy of an automated email, made of sample details, to one address. Nothing is recorded:
 * it isn't a message to a guest. The rule for team email applies (section 7): off the live site it
 * goes only to the team alert inbox or a …@resend.dev address.
 */
export async function sendTestCopyFlow(input: {
  template: TemplateName;
  to: string;
}): Promise<void> {
  const delivery = resolveDelivery(input.to, "EMAIL", "team", messagingEnv());
  if (!delivery.deliverTo || delivery.redirected) {
    throw new UserFacingError(
      "Test emails from this test site can only be sent to the team alert inbox or an @resend.dev address."
    );
  }
  const email = renderSampleEmail(input.template);
  try {
    await deliverEmail({
      to: delivery.deliverTo,
      subject: `[Test] ${email.subject}`,
      html: email.html,
      text: email.text,
      ...(email.attachments ? { attachments: email.attachments } : {}),
      idempotencyKey: `test-copy:${randomUUID()}`,
    });
  } catch (error) {
    console.error(`[message] Test copy of ${input.template}:`, error);
    throw new UserFacingError("The email service rejected the test. Try again in a few minutes.");
  }
}
