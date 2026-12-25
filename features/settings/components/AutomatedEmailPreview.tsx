"use client";

import { sendAutomatedEmailTestAction } from "@/features/settings/automated-emails.actions";
import { EmailPreviewPanel } from "@/shared/admin/components/EmailPreviewPanel";
import { SendTestButton } from "@/shared/admin/components/SendTestButton";

/** One automated email with sample details, and a test copy of it. */
export function AutomatedEmailPreview({
  slug,
  from,
  subject,
  previewText,
  html,
  myEmail,
}: {
  slug: string;
  from: string;
  subject: string;
  previewText: string;
  html: string;
  myEmail: string;
}) {
  return (
    <EmailPreviewPanel
      from={from}
      subject={subject}
      previewText={previewText}
      html={html}
      actions={
        <SendTestButton
          myEmail={myEmail}
          send={(to) => sendAutomatedEmailTestAction({ slug, to })}
        />
      }
    />
  );
}
