"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { assignInquiryAction, claimInquiryAction } from "@/features/inquiries/inquiries.actions";
import type { StaffOption } from "@/features/pipeline/domain/assign-picker";
import type { LeadView, PipelineLeadRow } from "@/features/pipeline/pipeline.types";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { cn, formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { AssignedCell } from "./AssignedCell";
import { CELL, HEAD, ROW_LINK } from "./list-table";
import { NextView } from "./NextView";
import { useRowRun } from "./use-row-run";

/**
 * Trips' Leads table, over the trips table (Aidan, 2026-11-02: "separate the
 * inquiry/lead and make that a table above the trips table"): Guest (name,
 * the email and phone to copy) · What they want · Came in from · Received ·
 * Next (Reply, Build the trip) · Assigned (admins: a broker's leads are all
 * their own). The open leads, or the closed ones on the Closed lane, or
 * every one that matches a search. A row opens the lead. On a phone each
 * lead is a block: name and who has it, the contact, what they want, where
 * and when it came in, then Next full width. The page hides the panel when
 * it has no leads.
 */

/** Rows before "Show all": the leads are few, and the trips table under them needs the room. */
const SHOWN = 3;

const TITLES: Record<LeadView, string> = {
  open: "Leads",
  closed: "Closed leads",
  all: "Leads",
};

/** The columns' widths, fixed so they stay put; What they want takes the rest. */
const COLS = {
  // Room for a usual email and the phone on one line.
  guest: "w-[30%]",
  channel: "w-[8.5rem]",
  received: "w-[8.5rem]",
  next: "w-[14%]",
  assigned: "w-[9.5rem]",
};

/**
 * The email and the phone, each copying on click (the click never opens the
 * row). The phone wraps under an email too long for the line, so the email
 * shows whole; only one wider than the column truncates.
 */
function Contact({ lead }: { lead: PipelineLeadRow }) {
  const phone = lead.phone ? formatPhoneNumberForDisplay(lead.phone) : null;
  if (!lead.email && !phone) {
    return <span className="block text-xs text-muted-foreground">No email or phone</span>;
  }
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
      {lead.email ? <CopyableText value={lead.email} label="email" className="min-w-0" /> : null}
      {phone ? <CopyableText value={phone} label="phone" className="shrink-0" /> : null}
    </span>
  );
}

export function LeadsTable({
  leads,
  total,
  view,
  viewerId,
  staff,
  canAssign,
  movesBrokers,
}: {
  leads: PipelineLeadRow[];
  /** Every lead that matches; more than `leads` past the door's first 50. */
  total: number;
  view: LeadView;
  viewerId: string;
  /** The admins a lead can go to. */
  staff: StaffOption[];
  /** The Assigned column, with Claim and Assign (admins). */
  canAssign: boolean;
  /** A super admin: moves a lead to or from a broker; a plain admin's broker leads read only. */
  movesBrokers: boolean;
}) {
  const router = useRouter();
  const { busy, run } = useRowRun();
  const [all, setAll] = useState(false);
  const shown = all ? leads : leads.slice(0, SHOWN);
  const hidden = leads.length - SHOWN;

  const assignedCell = (lead: PipelineLeadRow) => (
    <AssignedCell
      what="lead"
      assigned={lead.assigned}
      clientBroker={lead.clientBroker}
      viewerId={viewerId}
      staff={staff}
      movesBrokers={movesBrokers}
      // A closed lead has nothing left to claim.
      claimable={!lead.closed}
      busy={busy === lead.key}
      onClaim={() => run(lead.key, () => claimInquiryAction(lead.id))}
      onAssign={(userId) => run(lead.key, () => assignInquiryAction(lead.id, userId))}
    />
  );

  return (
    <GlassPanel
      flush
      className="shrink-0"
      title={
        <>
          {TITLES[view]}
          <span className="ml-2 font-normal tabular-nums text-muted-foreground">{total}</span>
        </>
      }
      aside={
        hidden > 0 ? (
          <Button
            type="button"
            variant="glass"
            size="pill-sm"
            aria-expanded={all}
            onClick={() => setAll(!all)}
          >
            {all
              ? "Show fewer"
              : total > leads.length
                ? `Show ${hidden} more`
                : `Show all ${total}`}
          </Button>
        ) : null
      }
    >
      {/* Phones: a block per lead. */}
      <ul className="border-t border-glass-border md:hidden">
        {shown.map((lead) => (
          <li
            key={lead.key}
            onClick={() => router.push(lead.href)}
            className="flex cursor-pointer flex-col gap-2.5 border-b border-glass-border px-5 py-4 transition-colors last:border-b-0 hover:bg-glass-inset focus-within:bg-glass-inset"
          >
            <div className="flex items-center justify-between gap-3">
              <Link
                href={lead.href}
                onClick={(e) => e.stopPropagation()}
                className={cn(ROW_LINK, "min-w-0 truncate text-[15px]")}
              >
                {lead.guestName}
              </Link>
              {canAssign && (lead.assigned || !lead.closed) ? assignedCell(lead) : null}
            </div>
            <Contact lead={lead} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{lead.wants}</p>
              {lead.wantsDetail ? (
                <p className="truncate text-[13px] text-muted-foreground">{lead.wantsDetail}</p>
              ) : null}
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {`${lead.channel} · ${lead.receivedDay}, ${lead.receivedTime}`}
            </p>
            {lead.next.kind !== "none" ? (
              <div className="flex">
                <NextView next={lead.next} wide />
              </div>
            ) : null}
          </li>
        ))}
      </ul>

      {/* From md: the table. Shown in full it stops at 40% of the screen and scrolls
          inside, so the trips table under it keeps its room. */}
      <div className="hidden max-h-[40vh] overflow-auto md:block">
        <table className="w-full min-w-[880px] table-fixed text-sm">
          <colgroup>
            <col className={COLS.guest} />
            <col />
            <col className={COLS.channel} />
            <col className={COLS.received} />
            <col className={COLS.next} />
            {canAssign ? <col className={COLS.assigned} /> : null}
          </colgroup>
          {/* Opaque and above the rows' buttons. */}
          <thead className="sticky top-0 z-20 bg-glass-solid">
            <tr className="border-y border-glass-border">
              <th scope="col" className={HEAD}>
                Guest
              </th>
              <th scope="col" className={HEAD}>
                What they want
              </th>
              <th scope="col" className={HEAD}>
                Came in from
              </th>
              <th scope="col" className={HEAD}>
                Received
              </th>
              <th scope="col" className={HEAD}>
                Next
              </th>
              {canAssign ? (
                <th scope="col" className={HEAD}>
                  Assigned
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {shown.map((lead) => (
              <tr
                key={lead.key}
                onClick={() => router.push(lead.href)}
                className="cursor-pointer border-b border-glass-border transition-colors last:border-b-0 hover:bg-glass-inset focus-within:bg-glass-inset"
              >
                <td className={CELL}>
                  {/* A real link, so it opens in a new tab. */}
                  <Link
                    href={lead.href}
                    onClick={(e) => e.stopPropagation()}
                    className={cn(ROW_LINK, "block truncate")}
                    title={lead.guestName}
                  >
                    {lead.guestName}
                  </Link>
                  <Contact lead={lead} />
                </td>
                <td className={CELL}>
                  <span className="block truncate font-semibold text-foreground">{lead.wants}</span>
                  {lead.wantsDetail ? (
                    <span
                      className="block truncate text-[13px] text-muted-foreground"
                      title={lead.wantsDetail}
                    >
                      {lead.wantsDetail}
                    </span>
                  ) : null}
                </td>
                <td className={CELL}>
                  <span className="block truncate text-foreground">{lead.channel}</span>
                </td>
                <td className={CELL}>
                  <span className="block truncate text-foreground">{lead.receivedDay}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">
                    {lead.receivedTime}
                  </span>
                </td>
                <td className={CELL}>
                  <NextView next={lead.next} />
                </td>
                {canAssign ? <td className={CELL}>{assignedCell(lead)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {all && total > leads.length ? (
        <p className="border-t border-glass-border px-5 py-3 text-[13px] text-muted-foreground">
          {`The first ${leads.length} of ${total}. Search to find the others.`}
        </p>
      ) : null}
    </GlassPanel>
  );
}
