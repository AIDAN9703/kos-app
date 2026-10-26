import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { AccessDenied } from "@/shared/lib/errors";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { getSession } from "@/shared/lib/utils/auth-utils";
import { formatCents } from "@/shared/money/cents";
import { TripsLeadsSwitch } from "@/features/trips/components/board/TripsLeadsSwitch";
import { getAssignableStaff } from "@/features/trips/trips-board.data";
import { CHANNEL_LABELS } from "@/features/trips/trip-presentation";
import { getInquiryPage } from "../inquiries.data";
import { ActivityTimeline } from "./ActivityTimeline";
import { InquiryActions, InquiryComposer } from "./InquiryActions";
import {
  CLOSE_REASON_LABELS,
  localDateLabel,
  REGION_LABELS,
  replyLabel,
  teamTime,
} from "./inquiry-presentation";
import { InquiryStatusChip } from "./InquiryStatusChip";

const FORM_LABELS = {
  HOME: "Homepage form",
  CONTACT: "Contact form",
  TERM_CHARTER: "Term charter form",
  BOAT_PAGE: "Boat page question",
} as const;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-3 last:border-b-0">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-sm text-foreground">{children}</dd>
    </div>
  );
}

const notSaid = <span className="text-muted-foreground">Not said</span>;

/**
 * One lead (rule 5), for the admin area (/admin/trips/leads/[id], under the
 * Trips · Leads switch) and the broker portal (/brokers/inquiries/[id]):
 * what they asked, who they are, and the activity, with claim, assign,
 * reply, note, close and "Start a trip" (the trip composer, which converts
 * it).
 */
export async function InquiryScreen({ portal, inquiryId }: { portal: "admin" | "broker"; inquiryId: string }) {
  const inquiry = await getInquiryPage(inquiryId).catch((error: unknown) => {
    if (error instanceof AccessDenied && error.status === 404) notFound();
    throw error;
  });
  const session = await getSession();
  const viewerId = session?.user.id ?? "";
  const staff = inquiry.canAssign ? await getAssignableStaff() : [];
  const now = new Date();

  const tripsBase = portal === "admin" ? "/admin/trips" : "/brokers/trips";
  const listPath = portal === "admin" ? "/admin/trips/leads" : "/brokers/inquiries";
  const reply = replyLabel(inquiry, now);
  const phone = formatPhoneNumberForDisplay(inquiry.customerPhone);
  const source = inquiry.websiteForm
    ? `${CHANNEL_LABELS[inquiry.channel]}, ${FORM_LABELS[inquiry.websiteForm].toLowerCase()}`
    : CHANNEL_LABELS[inquiry.channel];

  return (
    <GlassPage>
      {portal === "admin" ? (
        <div className="mb-4">
          <TripsLeadsSwitch active="leads" />
        </div>
      ) : null}
      <GlassHeader
        back={listPath}
        title={inquiry.customerName}
        meta={
          <>
            <InquiryStatusChip status={inquiry.status} />
            <span>{source}</span>
            <span aria-hidden>·</span>
            <span>Received {teamTime(inquiry.createdAt, now)}</span>
            {reply ? (
              <span className={reply.overdue ? "font-medium text-destructive" : undefined}>{reply.text}</span>
            ) : null}
            <span aria-hidden>·</span>
            <span>
              {inquiry.staffUserId
                ? `Assigned to ${inquiry.staffUserId === viewerId ? "you" : (inquiry.staffName ?? "Staff")}`
                : "Unassigned"}
            </span>
          </>
        }
        actions={
          <InquiryActions
            inquiryId={inquiry.id}
            status={inquiry.status}
            assignedId={inquiry.staffUserId}
            assignedName={inquiry.staffName}
            viewerId={viewerId}
            canEdit={inquiry.canEdit}
            canAssign={inquiry.canAssign}
            staff={staff}
            newTripHref={`${tripsBase}/new?inquiryId=${inquiry.id}`}
            tripHref={inquiry.convertedTripId ? `${tripsBase}/${inquiry.convertedTripId}` : null}
          />
        }
      />

      {!inquiry.canEdit && inquiry.staffUserId === null ? (
        <p className="glass-panel mb-4 px-5 py-3 text-sm text-muted-foreground">
          Nobody has this lead yet. Claim it to reply, add notes or start a trip.
        </p>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <GlassPanel title="What they asked">
            {inquiry.message ? (
              <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-foreground">{inquiry.message}</p>
            ) : (
              <p className="text-sm text-muted-foreground">They didn&apos;t leave a message.</p>
            )}
            <dl className="mt-1">
              <Row label="Date">{inquiry.preferredDate ? localDateLabel(inquiry.preferredDate) : notSaid}</Row>
              <Row label="Guests">{inquiry.guestCount ?? notSaid}</Row>
              <Row label="Boat">{inquiry.boatName ?? notSaid}</Row>
              <Row label="Region">{inquiry.regionId ? REGION_LABELS[inquiry.regionId] : notSaid}</Row>
              <Row label="Occasion">{inquiry.occasion ?? notSaid}</Row>
              <Row label="Budget">
                {inquiry.budgetCents !== null ? formatCents(inquiry.budgetCents, { showZeroCents: false }) : notSaid}
              </Row>
            </dl>
          </GlassPanel>

          <GlassPanel
            title="Guest"
            aside={
              portal === "admin" ? (
                <Link
                  href={`/admin/people/${inquiry.customerId}`}
                  className="text-xs font-semibold text-primary underline-offset-4 hover:underline"
                >
                  Open
                </Link>
              ) : null
            }
          >
            <dl>
              <Row label="Name">{inquiry.customerName}</Row>
              <Row label="Email">
                {inquiry.customerEmail ? (
                  <CopyableText value={inquiry.customerEmail} label="email" className="text-sm text-foreground" />
                ) : (
                  notSaid
                )}
              </Row>
              <Row label="Phone">
                {phone ? <CopyableText value={phone} label="phone" className="text-sm text-foreground" /> : notSaid}
              </Row>
            </dl>
          </GlassPanel>

          {inquiry.status === "CLOSED" && inquiry.closeReason ? (
            <GlassPanel title="Closed">
              <p className="text-sm text-foreground">{CLOSE_REASON_LABELS[inquiry.closeReason]}</p>
            </GlassPanel>
          ) : null}
        </div>

        <ActivityTimeline
          items={inquiry.timeline}
          now={now}
          actions={inquiry.canEdit ? <InquiryComposer inquiryId={inquiry.id} /> : undefined}
          className="lg:sticky lg:top-0"
        />
      </div>
    </GlassPage>
  );
}
