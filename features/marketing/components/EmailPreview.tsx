"use client";

import { useState, type ReactNode } from "react";
import {
  renderCampaignEmail,
  type CampaignEmailContent,
} from "@/features/marketing/lib/campaign-email";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * An email as it lands in an inbox: who it's from, its subject, and the email itself at a
 * computer's width or a phone's. Drawn by the renderer that sends it, so it can't drift. A
 * draft's, a sent campaign's and the welcome email's.
 */
export function EmailPreview({
  id,
  from,
  subject,
  content,
  mailingAddress,
  firstName,
  actions,
}: {
  /** A link's target ("See the email"). */
  id?: string;
  from: string;
  subject: string;
  content: CampaignEmailContent;
  mailingAddress: string | null;
  /** Whose name stands in for each person's. */
  firstName: string;
  /** Beside the size, e.g. Send a test. */
  actions?: ReactNode;
}) {
  const [device, setDevice] = useState<"computer" | "phone">("computer");
  const { html } = renderCampaignEmail(content, {
    kind: "sample",
    mailingAddress: mailingAddress ?? "",
    firstName,
  });
  const written =
    content.heading.trim() || content.body.trim() || content.imageUrl || content.offer;
  return (
    <GlassPanel id={id} flush className="scroll-mt-5">
      <div className="flex flex-col gap-3 border-b border-glass-border px-5 py-4">
        <div className="min-w-0">
          <p className="truncate text-meta text-muted-foreground">{from}</p>
          <p className="line-clamp-2 text-body font-semibold break-words">
            {subject.trim() || "No subject yet"}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedPills
            label="See it on"
            value={device}
            onChange={setDevice}
            options={[
              { value: "computer", label: "Computer" },
              { value: "phone", label: "Phone" },
            ]}
          />
          {actions}
        </div>
      </div>
      {/* The email's own canvas color, as in an inbox. As tall as the screen leaves it beside a
          form, so a bar at the page's bottom never covers its end. */}
      <div className="flex h-[620px] justify-center overflow-hidden bg-[#f4f1ea] xl:h-[calc(100svh-var(--top-bar-h,73px)-20rem)] xl:min-h-[420px]">
        {written ? (
          <iframe
            title="The email"
            srcDoc={html}
            sandbox=""
            className={cn(
              "h-full w-full border-0 bg-white transition-[max-width]",
              device === "phone" ? "max-w-[390px]" : "max-w-full"
            )}
          />
        ) : (
          <p className="self-center px-5 text-center text-body text-[#334155]">
            Your email shows here as you write it.
          </p>
        )}
      </div>
    </GlassPanel>
  );
}
