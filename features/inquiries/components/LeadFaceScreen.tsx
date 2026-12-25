import type { ReactNode } from "react";
import { formatDistanceStrict } from "date-fns";
import { redirect } from "next/navigation";
import { ReplyBox } from "@/features/pipeline/components/ReplyBox";
import { regionNameIn } from "@/features/settings/domain/regions";
import { getRegionChoices } from "@/features/settings/regions.data";
import { BOOKING_SOURCE_LABELS } from "@/features/trips/trip-presentation";
import { getAssignChoices } from "@/features/trips/trips-board.data";
import { pageError } from "@/shared/lib/utils/page-errors";
import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import { LEAD_BECAME_TEAMS } from "../domain/inquiry-status";
import { leadSlot } from "../domain/lead-slot";
import { getInquiryPage } from "../inquiries.data";
import { ActivityTimeline } from "./ActivityTimeline";
import { CLOSE_REASON_LABELS, localDateLabel } from "./inquiry-presentation";
import { LeadFreeBoats } from "./LeadFreeBoats";
import { LeadHeader } from "./LeadHeader";
import { teamToday } from "@/shared/domain/local-time";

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

/**
 * The lead face (PORTALS 9.3), for the admin area (/admin/trips/leads/[id])
 * and the broker portal (/brokers/trips/leads/[id]): the trip page's layout
 * for a question with no boat or price yet, one column at full width.
 * - The header, with Reply and Build the trip, and ⋯ Close or Reopen.
 * - What they asked, their budget among it (a lead's money is only that,
 *   so it gets no card of its own), only what they said, with one line
 *   naming the rest, then Free boats for their date and
 *   group (while the viewer can build it, and not once the date has
 *   passed), and the timeline with the reply box on top.
 * A lead that became a trip opens the trip; a broker's that became a trip
 * they can't open (no convertedTripId) reads only, with one line saying so.
 * `reply` (Reply on Trips) opens with the box ready to type.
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
  // Still here and Converted: the trip it became isn't the viewer's to open.
  const elsewhere = lead.status === "CONVERTED";
  // Assigning is the admin portal's: under /brokers an admin sees what a broker sees.
  const canAssign = portal === "admin" && lead.canAssign;
  const assign = canAssign
    ? await getAssignChoices({ customerId: lead.customerId, assignedId: lead.staffUserId })
    : null;
  const region = lead.regionId ? regionNameIn(await getRegionChoices(), lead.regionId) : null;
  const now = new Date();

  const source = lead.websiteForm
    ? `${BOOKING_SOURCE_LABELS[lead.source]}, ${FORM_LABELS[lead.websiteForm]}`
    : BOOKING_SOURCE_LABELS[lead.source];
  const replied = lead.firstRepliedAt !== null || lead.status !== "NEW";
  const length = lead.durationDays
    ? `${lead.durationDays} ${lead.durationDays === 1 ? "day" : "days"}`
    : lead.durationHours
      ? `${lead.durationHours} ${lead.durationHours === 1 ? "hour" : "hours"}`
      : null;
  const passed = lead.preferredDate !== null && lead.preferredDate < teamToday(now);
  const when = lead.preferredDate
    ? [
        localDateLabel(lead.preferredDate, now),
        lead.preferredTimeOfDay && lead.preferredTimeOfDay !== "FLEXIBLE"
          ? TIME_OF_DAY_LABELS[lead.preferredTimeOfDay].toLowerCase()
          : null,
        lead.dateFlexible ? "flexible" : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;
  const slot = leadSlot(lead);
  // What they said, then one muted line naming what they didn't.
  const facts: { label: string; value: ReactNode; wide?: boolean }[] = [
    {
      label: "Date",
      wide: true,
      value: when ? (
        <>
          {when}
          {passed ? <span className="font-medium text-warning"> · passed</span> : null}
        </>
      ) : null,
    },
    { label: "Guests", value: lead.guestCount },
    {
      label: "Budget",
      value:
        lead.budgetCents !== null ? (
          <span className="tabular-nums">
            {formatCents(lead.budgetCents, { showZeroCents: false })}
          </span>
        ) : null,
    },
    { label: "Length", value: length },
    { label: "Boat", value: lead.boatName },
    { label: "Region", value: region },
    { label: "Occasion", value: lead.occasion },
    { label: "Where", value: lead.destination },
  ];
  const said = facts.filter((f) => f.value !== null && f.value !== undefined && f.value !== "");
  const notSaid = facts.filter((f) => !said.includes(f));

  return (
    <GlassPage>
      <div className="flex flex-col gap-5">
        <LeadHeader
          inquiryId={lead.id}
          status={lead.status}
          replied={replied}
          guestName={lead.customerName}
          guestHref={portal === "admin" ? `/admin/directory/${lead.customerId}` : null}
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
          assign={assign}
          canAssign={canAssign}
          canEdit={lead.canEdit}
          buildHref={lead.canBuild ? `${tripsBase}/new?leadId=${lead.id}` : null}
          backHref={portal === "admin" ? "/admin/trips" : "/brokers"}
        />

        <GlassPanel
          title="What they asked"
          aside={<span className="text-[13px] text-muted-foreground">{source}</span>}
        >
          {/* Three to a row from xl, two from md. The clip hides the last row's hairlines, however many it holds. */}
          {said.length > 0 ? (
            <div className="overflow-hidden">
              <dl className="-mb-px grid grid-cols-1 gap-x-8 md:grid-cols-2 xl:grid-cols-3">
                {said.map((f) => (
                  <Fact key={f.label} label={f.label} wide={f.wide}>
                    {f.value}
                  </Fact>
                ))}
              </dl>
            </div>
          ) : null}
          {notSaid.length > 0 ? (
            <p className="text-[13px] text-muted-foreground">
              Not said: {notSaid.map((f) => f.label.toLowerCase()).join(", ")}
            </p>
          ) : null}
          {lead.message ? (
            <div>
              <p className="text-[13px] text-muted-foreground">Their message</p>
              <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed text-foreground">
                {lead.message}
              </p>
            </div>
          ) : null}
          {elsewhere ? <p className="text-sm text-muted-foreground">{LEAD_BECAME_TEAMS}</p> : null}
          {lead.status === "CLOSED" && lead.closeReason ? (
            <p className="text-sm text-muted-foreground">
              Closed:{" "}
              <span className="font-semibold text-foreground">
                {CLOSE_REASON_LABELS[lead.closeReason]}
              </span>
            </p>
          ) : null}
        </GlassPanel>

        {lead.canBuild && !passed ? (
          <LeadFreeBoats
            inquiryId={lead.id}
            query={slot}
            assumedLength={slot !== null && length === null ? slot.length : null}
            tripsBase={tripsBase}
          />
        ) : null}

        <ActivityTimeline
          title="Timeline"
          items={lead.timeline}
          now={now}
          composer={
            lead.canEdit ? (
              <ReplyBox
                target={{ kind: "lead", inquiryId: lead.id }}
                guestName={lead.customerName}
                email={lead.customerEmail}
                phone={lead.customerPhone}
                canText={lead.customerCanText}
                autoFocus={reply}
              />
            ) : null
          }
        />
      </div>
    </GlassPage>
  );
}
