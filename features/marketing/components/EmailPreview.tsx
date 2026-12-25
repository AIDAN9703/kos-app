"use client";

import type { ReactNode } from "react";
import {
  renderCampaignEmail,
  type CampaignEmailContent,
} from "@/features/marketing/lib/campaign-email";
import { EmailPreviewPanel } from "@/shared/admin/components/EmailPreviewPanel";

/**
 * A marketing email in the preview panel, drawn by the renderer that sends it, so it can't drift. A
 * draft's, a sent campaign's and the welcome email's.
 */
export function EmailPreview({
  content,
  mailingAddress,
  firstName,
  ...panel
}: {
  id?: string;
  from: string;
  subject: string;
  content: CampaignEmailContent;
  mailingAddress: string | null;
  /** Whose name stands in for each person's. */
  firstName: string;
  actions?: ReactNode;
  overBar?: boolean;
}) {
  const written =
    content.heading.trim() || content.body.trim() || content.imageUrl || content.offer;
  const { html } = renderCampaignEmail(content, {
    kind: "sample",
    mailingAddress: mailingAddress ?? "",
    firstName,
  });
  return (
    <EmailPreviewPanel {...panel} previewText={content.previewText} html={written ? html : null} />
  );
}
