"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  renderCampaignEmail,
  type CampaignEmailContent,
} from "@/features/marketing/lib/campaign-email";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The email itself, as tall as it is: what scrolls is the panel around it. The page may measure it
 * (`allow-same-origin`), but nothing in it runs, and its links don't open.
 */
function EmailFrame({ html, phone }: { html: string; phone: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const [height, setHeight] = useState<number | null>(null);

  /** Follows the email's height from here on: a picture that loads, a narrower screen. */
  function measure() {
    observer.current?.disconnect();
    const body = frame.current?.contentDocument?.body;
    if (!body) return;
    observer.current = new ResizeObserver(() => setHeight(body.offsetHeight || null));
    observer.current.observe(body);
  }

  useEffect(() => {
    // The server's page may have loaded it before React was listening.
    measure();
    return () => observer.current?.disconnect();
  }, []);

  return (
    <iframe
      ref={frame}
      title="Email preview"
      srcDoc={html}
      sandbox="allow-same-origin"
      tabIndex={-1}
      onLoad={measure}
      style={height === null ? undefined : { height }}
      className={cn(
        "pointer-events-none mx-auto block h-[560px] w-full border-0 bg-white transition-[max-width]",
        phone ? "my-5 max-w-[390px] rounded-2xl" : "max-w-full"
      )}
    />
  );
}

/**
 * An email as it lands in an inbox: who it's from, its subject line and preview text, and the
 * email itself at a desktop's width or a phone's. Drawn by the renderer that sends it, so it can't
 * drift. A draft's, a sent campaign's and the welcome email's.
 */
export function EmailPreview({
  id,
  from,
  subject,
  content,
  mailingAddress,
  firstName,
  actions,
  overBar = false,
}: {
  /** A link's target (Preview, on a phone). */
  id?: string;
  from: string;
  subject: string;
  content: CampaignEmailContent;
  mailingAddress: string | null;
  /** Whose name stands in for each person's. */
  firstName: string;
  /** Beside the size, e.g. Send test email. */
  actions?: ReactNode;
  /** The page has a bar at its bottom: the email ends above it. */
  overBar?: boolean;
}) {
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const { html } = renderCampaignEmail(content, {
    kind: "sample",
    mailingAddress: mailingAddress ?? "",
    firstName,
  });
  const written =
    content.heading.trim() || content.body.trim() || content.imageUrl || content.offer;
  const inbox = [
    { label: "From", value: from },
    { label: "Subject line", value: subject.trim() },
    { label: "Preview text", value: content.previewText.trim() },
  ];
  return (
    <GlassPanel
      id={id}
      title="Preview"
      flush
      // Beside a form it fits the screen under the page's title, and a longer email scrolls in it.
      className={cn(
        "scroll-mt-5",
        overBar
          ? "xl:max-h-[calc(100svh-var(--top-bar-h,73px)-13.5rem)]"
          : "xl:max-h-[calc(100svh-var(--top-bar-h,73px)-10rem)]"
      )}
      aside={
        <div className="flex items-center gap-2">
          {/* On a phone the page is as narrow as Mobile already. */}
          <SegmentedPills
            label="Preview size"
            size="sm"
            value={device}
            onChange={setDevice}
            className="max-sm:hidden"
            options={[
              { value: "desktop", label: "Desktop" },
              { value: "mobile", label: "Mobile" },
            ]}
          />
          {actions}
        </div>
      }
    >
      <dl className="grid shrink-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 border-b border-glass-border px-5 pb-4 text-[13px]">
        {inbox.map(({ label, value }) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd
              className={cn(
                "line-clamp-2 wrap-anywhere",
                value ? "font-medium" : "text-muted-foreground"
              )}
            >
              {value || "None"}
            </dd>
          </div>
        ))}
      </dl>
      {written ? (
        <div className="min-h-0 overflow-y-auto bg-glass-inset [scrollbar-width:thin]">
          <EmailFrame html={html} phone={device === "mobile"} />
        </div>
      ) : (
        <EmptyLine className="px-5 py-10 text-center">Add content to see the email here.</EmptyLine>
      )}
    </GlassPanel>
  );
}
