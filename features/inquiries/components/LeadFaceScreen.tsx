import type { ReactNode } from "react";
import { formatDistanceStrict } from "date-fns";
import { redirect } from "next/navigation";
import { ReplyBox } from "@/features/pipeline/components/ReplyBox";
import { CHANNEL_LABELS } from "@/features/trips/trip-presentation";
import { getAssignableStaff } from "@/features/trips/trips-board.data";
import { pageError } from "@/features/trips/components/trip-page/page-errors";
import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import { leadSlot } from "../domain/lead-slot";
import { getInquiryPage } from "../inquiries.data";
import { ActivityTimeline } from "./ActivityTimeline";
import { CLOSE_REASON_LABELS, localDateLabel, REGION_LABELS } from "./inquiry-presentation";
import { LeadFreeBoats } from "./LeadFreeBoats";
import { LeadHeader } from "./LeadHeader";

const TIME_OF_DAY_LABELS = {
  MORNING: "Morning",
  AFTERNOON: "Afternoon",
  EVENING: "Evening",
  FLEXIBLE: "Any time",
} as const;

const FORM_LABELS = {
  HOME: "homepage form",
  CONTACT: "contact form",
  TERM_CHARTER: "term charter form",
  BOAT_PAGE: "boat page",
} as const;

/** One thing they asked: the label on the left, the answer on the right, a hairline under it. */
function Fact({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div
      className={cn(
        "flex min-h-11 items-baseline justify-between gap-4 border-b border-glass-border py-2.5",
        wide && "md:col-span-2"
      )}
    >
      <dt className="shrink-0 text-[13px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-sm font-semibold text-foreground">{children}</dd>
    </div>
  );
}

const notSaid = <span className="font-medium text-muted-foreground">Not said</span>;

/**
 * The lead face (PORTALS 9.3), for the admin area (/admin/trips/leads/[id])
 * and the broker portal (/brokers/trips/leads/[id]): the trip page's layout
 * for a question with no boat or price yet.
 * - The header, with Reply then Build the trip, and ⋯ Close or Reopen.
 * - Left: what they asked, Free boats for their date and group, and the
 *   timeline with the reply box on top.
 * - Right: the money card, which for a lead is only their budget (none
 *   without one; the left side then takes the width).
 * A lead that became a trip opens the trip. `reply` (Reply on Today or
 * Trips) opens with the box ready to type.
 */
export async function LeadFaceScreen({
  portal,
  inquiryId,
  reply = false,
}: {
  portal: "admin" | "broker";
  inquiryId: string;
  reply?: boolean;
}) {
  const leadsBase = portal === "admin" ? "/admin/trips/leads" : "/brokers/trips/leads";
  const tripsBase = portal === "admin" ? "/admin/trips" : "/brokers/trips";
  const lead = await getInquiryPage(inquiryId).catch(pageError(`${leadsBase}/${inquiryId}`));
  if (lead.convertedTripId) redirect(`${tripsBase}/${lead.convertedTripId}`);
  const staff = lead.canAssign ? await getAssignableStaff() : [];
  const now = new Date();

  const source = lead.websiteForm
    ? `${CHANNEL_LABELS[lead.channel]}, ${FORM_LABELS[lead.websiteForm]}`
    : CHANNEL_LABELS[lead.channel];
  const replied = lead.firstRepliedAt !== null || lead.status !== "NEW";
  const length = lead.durationDays
    ? `${lead.durationDays} ${lead.durationDays === 1 ? "day" : "days"}`
    : lead.durationHours
      ? `${lead.durationHours} ${lead.durationHours === 1 ? "hour" : "hours"}`
      : null;
  const when = lead.preferredDate
    ? [
        localDateLabel(lead.preferredDate),
        lead.preferredTimeOfDay && lead.preferredTimeOfDay !== "FLEXIBLE"
          ? TIME_OF_DAY_LABELS[lead.preferredTimeOfDay].toLowerCase()
          : null,
        lead.dateFlexible ? "flexible" : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  return (
    <GlassPage>
      <LeadHeader
        inquiryId={lead.id}
        status={lead.status}
        replied={replied}
        guestName={lead.customerName}
        guestHref={portal === "admin" ? `/admin/people/${lead.customerId}` : null}
        created={`Created ${formatDistanceStrict(lead.createdAt, now)} ago`}
        boatImage={lead.boatImage}
        email={lead.customerEmail}
        phone={lead.customerPhone}
        assigned={
          lead.staffUserId
            ? { userId: lead.staffUserId, name: lead.staffName?.trim() || "Staff" }
            : null
        }
        viewerId={lead.viewerId}
        staff={staff}
        canAssign={lead.canAssign}
        canEdit={lead.canEdit}
        canReply={lead.canReply}
        buildHref={`${tripsBase}/new?leadId=${lead.id}`}
        backHref={portal === "admin" ? "/admin/trips" : "/brokers"}
      />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
        {/* The money card: on top on a phone, the right rail from xl. */}
        {lead.budgetCents !== null ? (
          <aside className="xl:sticky xl:top-6 xl:order-last xl:col-span-4">
            <GlassPanel title="Money">
              <p className="flex items-baseline justify-between gap-3">
                <span className="text-[13px] text-muted-foreground">Budget</span>
                <span className="text-lg font-semibold tabular-nums text-foreground">
                  {formatCents(lead.budgetCents, { showZeroCents: false })}
                </span>
              </p>
            </GlassPanel>
          </aside>
        ) : null}

        <div
          className={cn(
            "flex min-w-0 flex-col gap-5",
            lead.budgetCents !== null ? "xl:col-span-8" : "xl:col-span-12"
          )}
        >
          <GlassPanel
            title="What they asked"
            aside={<span className="text-[13px] text-muted-foreground">{source}</span>}
          >
            {/* No hairline under the last row (two side by side from md), as the trip's rows. */}
            <dl className="grid grid-cols-1 gap-x-8 md:grid-cols-2 [&>:last-child]:border-b-0 md:[&>:nth-last-child(2)]:border-b-0">
              <Fact label="Date" wide>
                {when ?? notSaid}
              </Fact>
              <Fact label="Guests">{lead.guestCount ?? notSaid}</Fact>
              <Fact label="Length">{length ?? notSaid}</Fact>
              <Fact label="Boat">{lead.boatName ?? notSaid}</Fact>
              <Fact label="Region">{lead.regionId ? REGION_LABELS[lead.regionId] : notSaid}</Fact>
              <Fact label="Occasion">{lead.occasion ?? notSaid}</Fact>
              <Fact label="Where">{lead.destination ?? notSaid}</Fact>
            </dl>
            {lead.message ? (
              <div className="pt-1">
                <p className="text-[13px] text-muted-foreground">Their message</p>
                <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed text-foreground">
                  {lead.message}
                </p>
              </div>
            ) : null}
            {lead.status === "CLOSED" && lead.closeReason ? (
              <p className="text-sm text-muted-foreground">
                Closed:{" "}
                <span className="font-semibold text-foreground">
                  {CLOSE_REASON_LABELS[lead.closeReason]}
                </span>
              </p>
            ) : null}
          </GlassPanel>

          {lead.status !== "CLOSED" ? (
            <LeadFreeBoats inquiryId={lead.id} query={leadSlot(lead)} tripsBase={tripsBase} />
          ) : null}

          <ActivityTimeline
            title="Timeline"
            items={lead.timeline}
            now={now}
            composer={
              lead.canReply ? (
                <ReplyBox
                  target={{ kind: "lead", inquiryId: lead.id }}
                  guestName={lead.customerName}
                  email={lead.customerEmail}
                  phone={lead.customerPhone}
                  canText={lead.customerCanText}
                  canNote={lead.canEdit}
                  autoFocus={reply}
                />
              ) : (
                <p className="border-b border-glass-border pb-4 text-sm text-muted-foreground">
                  Someone else has this lead.
                </p>
              )
            }
          />
        </div>
      </div>
    </GlassPage>
  );
}
