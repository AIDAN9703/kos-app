"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { createColumnHelper, type ColumnDef } from "@tanstack/react-table";
import { homeToday, licenseExpiryDay } from "@/features/profiles/captain-license";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { Avatar, AvatarFallback, AvatarImage } from "@/shared/components/ui/avatar";
import { diffDays } from "@/shared/domain/local-time";
import { cn, formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import {
  formatBps,
  pillKeyNumber,
  type PeoplePill,
  type PersonRole,
  type PillKeyNumber,
} from "../domain/people";
import type { PaidBy, PeopleListItem } from "../people.types";
import { calendarDayWords, dayWords, telHref } from "./people-presentation";
import { PersonRoleChips, PersonTag } from "./PersonRoleChips";

const col = createColumnHelper<PeopleListItem>();
const usd = (cents: number) => formatCentsAsCurrency(cents, { showCents: false });

/** Hidden on phones: the person cell carries the phone there. */
const WIDE = { headerClassName: "hidden md:table-cell", cellClassName: "hidden md:table-cell" };

const PAID_BY: Record<PaidBy, { label: string; className: string }> = {
  DIRECT_DEPOSIT: { label: "Direct deposit", className: "text-foreground" },
  ZELLE: { label: "Zelle", className: "text-foreground" },
  NOT_SET: { label: "Not set", className: "font-medium text-warning" },
};

/** A number as the table says it: US numbers in one format, with or without the stored +1. */
function phoneWords(phone: string | null | undefined): string {
  return formatPhoneNumberForDisplay(phone).replace(/^\+1 (?=\()/, "");
}

const EMPTY: Record<string, { title: string; description: string }> = {
  guest: {
    title: "No guests yet",
    description: "Guests show here once they book or ask about a trip.",
  },
  owner: { title: "No owners yet", description: "Add one with the + button." },
  crew: {
    title: "No captains or crew yet",
    description: "Make someone a captain or crew from the ⋯ on their page.",
  },
  broker: { title: "No brokers yet", description: "Add one with the + button." },
  staff: { title: "No staff yet", description: "Add someone with the + button." },
};

/** The role every row of a pill has, so its chip would only repeat the pill. */
const PILL_ROLE: Partial<Record<PeoplePill, PersonRole>> = {
  guest: "guest",
  owner: "owner",
  broker: "broker",
};

/** Short quiet values (dates, "—"); kept on one line so a phone's narrow column doesn't split "Oct 28". */
function Muted({ children }: { children: React.ReactNode }) {
  return (
    <span className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">{children}</span>
  );
}

/** A day in a cell: "Thu, Oct 29", without the weekday on a phone, where the column must stay narrow. */
function Day({ at, now }: { at: Date | null; now: Date }) {
  const words = dayWords(at, now);
  if (!words) return <Muted>—</Muted>;
  const [weekday, ...rest] = words.split(", ");
  return (
    <Muted>
      <span className="max-md:hidden">{weekday}, </span>
      {rest.join(", ")}
    </Muted>
  );
}

function Num({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("text-sm tabular-nums text-foreground", className)}>{children}</span>;
}

/**
 * An owner's People cell: the first two on its team, then "+N more"; "Invited"
 * while only an invite is open, "No one yet" with nobody. KOS fleet has no team.
 */
function OwnerPeople({ row }: { row: PeopleListItem }) {
  const info = row.ownerInfo;
  if (!info || row.keptByKos) return <Muted>—</Muted>;
  if (info.people.length === 0) {
    return <Muted>{info.portal === "INVITED" ? "Invited" : "No one yet"}</Muted>;
  }
  const more = info.people.length - 2;
  return (
    <span className="flex min-w-0 max-w-[18rem] items-baseline gap-1.5 text-sm">
      <span className="truncate text-foreground">{info.people.slice(0, 2).join(", ")}</span>
      {more > 0 ? (
        <span className="shrink-0 whitespace-nowrap text-muted-foreground">+{more} more</span>
      ) : null}
    </span>
  );
}

function PersonCell({ row, hideRole }: { row: PeopleListItem; hideRole: PersonRole | null }) {
  const phone = phoneWords(row.phone) || null;
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar className="size-9 shrink-0 ring-1 ring-glass-border">
        {row.image ? <AvatarImage src={row.image} alt="" /> : null}
        <AvatarFallback className="bg-glass-inset text-xs font-semibold text-foreground/85">
          {row.initials}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-sm font-medium text-foreground">{row.name}</span>
          <PersonRoleChips roles={row.roles} deactivated={row.deactivated} hide={hideRole}>
            {row.noLogin ? <PersonTag>No login</PersonTag> : null}
            {row.keptByKos ? <PersonTag>Kept by KOS</PersonTag> : null}
          </PersonRoleChips>
        </div>
        {phone ? (
          // On a phone the row is a card: the number is a tap to call.
          <a
            href={telHref(row.phone!)}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 mt-0.5 inline-block text-xs tabular-nums text-muted-foreground md:hidden"
          >
            {phone}
          </a>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The columns each pill shows (PORTALS 9.6), the key number staying on
 * phones. A column that would only repeat the chips is left out, and so is
 * one with nothing in it on any row of the page.
 */
function columnsFor(
  pill: PeoplePill | null,
  now: Date,
  rows: PeopleListItem[]
): ColumnDef<PeopleListItem, unknown>[] {
  const key: PillKeyNumber = pillKeyNumber(pill);
  const meta = (k: PillKeyNumber) => (k === key ? undefined : WIDE);
  const hideRole = (pill && PILL_ROLE[pill]) ?? null;
  const person = col.display({
    id: "person",
    header: pill === "owner" ? "Owner" : pill === "broker" ? "Broker" : "Person",
    cell: ({ row }) => <PersonCell row={row.original} hideRole={hideRole} />,
  });
  const email = col.display({
    id: "email",
    header: "Email",
    meta: WIDE,
    cell: ({ row }) =>
      row.original.email ? (
        <CopyableText
          value={row.original.email}
          label="email"
          className="-ml-0.5 max-w-[18rem] text-sm"
        />
      ) : (
        <Muted>—</Muted>
      ),
  });
  const phone = col.display({
    id: "phone",
    header: "Phone",
    meta: WIDE,
    cell: ({ row }) => {
      const p = phoneWords(row.original.phone);
      return p ? (
        <CopyableText value={p} label="phone" className="-ml-0.5 text-sm" />
      ) : (
        <Muted>—</Muted>
      );
    },
  });

  switch (pill) {
    case "guest":
      return [
        person,
        email,
        phone,
        col.display({
          id: "trips",
          header: "Trips",
          meta: meta("trips"),
          cell: ({ row }) => <Num>{row.original.guest?.trips ?? 0}</Num>,
        }),
        col.display({
          id: "booked",
          header: "Booked value",
          meta: WIDE,
          cell: ({ row }) =>
            row.original.guest?.bookedCents ? (
              <Num>{usd(row.original.guest.bookedCents)}</Num>
            ) : (
              <Muted>—</Muted>
            ),
        }),
        col.display({
          id: "lastTrip",
          header: "Last trip",
          meta: WIDE,
          cell: ({ row }) => <Day at={row.original.guest?.lastTripAt ?? null} now={now} />,
        }),
      ];
    case "owner":
      return [
        person,
        phone,
        col.display({
          id: "boats",
          header: "Boats",
          meta: WIDE,
          cell: ({ row }) => <Num>{row.original.ownerInfo?.boats ?? 0}</Num>,
        }),
        col.display({
          id: "paidBy",
          header: "Paid by",
          meta: WIDE,
          cell: ({ row }) => {
            const info = row.original.ownerInfo;
            if (!info || row.original.keptByKos) return <Muted>—</Muted>;
            return (
              <span className={cn("text-sm", PAID_BY[info.paidBy].className)}>
                {PAID_BY[info.paidBy].label}
              </span>
            );
          },
        }),
        col.display({
          id: "owed",
          header: "Owed now",
          meta: meta("owedNow"),
          cell: ({ row }) =>
            row.original.ownerInfo?.owedNowCents ? (
              <Num className="font-medium">{usd(row.original.ownerInfo.owedNowCents)}</Num>
            ) : (
              <Muted>—</Muted>
            ),
        }),
        col.display({
          id: "people",
          header: "People",
          meta: WIDE,
          cell: ({ row }) => <OwnerPeople row={row.original} />,
        }),
      ];
    case "crew": {
      const anyNext = rows.some((r) => r.crewInfo?.nextTripAt);
      const anyThisMonth = rows.some((r) => (r.crewInfo?.tripsThisMonth ?? 0) > 0);
      return [
        person,
        phone,
        ...(anyNext
          ? [
              col.display({
                id: "next",
                header: "Next trip",
                meta: meta("nextTrip"),
                cell: ({ row }) => <Day at={row.original.crewInfo?.nextTripAt ?? null} now={now} />,
              }),
            ]
          : []),
        ...(anyThisMonth
          ? [
              col.display({
                id: "month",
                header: "Trips this month",
                meta: WIDE,
                cell: ({ row }) => <Num>{row.original.crewInfo?.tripsThisMonth ?? 0}</Num>,
              }),
            ]
          : []),
        col.display({
          id: "license",
          header: "License runs out",
          meta: WIDE,
          cell: ({ row }) => {
            const c = row.original.crewInfo;
            // Crew need no license; a captain with none on file can't be put on a trip.
            if (!c?.captain) return <Muted>—</Muted>;
            if (!c.licenseExpiresAt) {
              return <span className="text-sm font-medium text-warning">Not on file</span>;
            }
            // Days, as the person page and the trip checks count them: it's good through its last day.
            const day = licenseExpiryDay(c.licenseExpiresAt);
            const days = diffDays(day, homeToday(now));
            return (
              <span
                className={cn(
                  "whitespace-nowrap text-sm tabular-nums",
                  days < 0
                    ? "font-medium text-destructive"
                    : days <= 60
                      ? "font-medium text-warning"
                      : "text-muted-foreground"
                )}
              >
                {days < 0 ? "Ran out " : null}
                {calendarDayWords(day, now)}
              </span>
            );
          },
        }),
      ];
    }
    case "broker":
      return [
        person,
        phone,
        col.display({
          id: "team",
          header: "Team or outside",
          meta: WIDE,
          cell: ({ row }) => (
            <Muted>
              {row.original.brokerInfo
                ? row.original.brokerInfo.isTeam
                  ? "Team"
                  : "Outside"
                : "—"}
            </Muted>
          ),
        }),
        col.display({
          id: "rate",
          header: "Commission",
          meta: meta("commission"),
          cell: ({ row }) => (
            <Num>{formatBps(row.original.brokerInfo?.commissionBps ?? null) ?? "—"}</Num>
          ),
        }),
        col.display({
          id: "owed",
          header: "Owed",
          meta: WIDE,
          cell: ({ row }) =>
            row.original.brokerInfo?.owedCents ? (
              <Num>{usd(row.original.brokerInfo.owedCents)}</Num>
            ) : (
              <Muted>—</Muted>
            ),
        }),
        col.display({
          id: "paid",
          header: "Paid this year",
          meta: WIDE,
          cell: ({ row }) =>
            row.original.brokerInfo?.paidThisYearCents ? (
              <Num>{usd(row.original.brokerInfo.paidThisYearCents)}</Num>
            ) : (
              <Muted>—</Muted>
            ),
        }),
      ];
    case "staff":
      return [
        person,
        phone,
        col.display({
          id: "open",
          header: "Open leads and trips",
          meta: meta("openWork"),
          cell: ({ row }) => {
            const s = row.original.staffInfo;
            if (!s || s.openLeads + s.openTrips === 0) return <Muted>—</Muted>;
            return (
              <Num>
                {s.openLeads} {s.openLeads === 1 ? "lead" : "leads"} · {s.openTrips}{" "}
                {s.openTrips === 1 ? "trip" : "trips"}
              </Num>
            );
          },
        }),
        col.display({
          id: "twoFactor",
          header: "Two-step sign-in",
          meta: WIDE,
          cell: ({ row }) =>
            row.original.staffInfo?.twoFactor ? (
              <span className="text-sm text-foreground">On</span>
            ) : (
              <span className="text-sm font-medium text-warning">Off</span>
            ),
        }),
      ];
    default:
      return [
        person,
        email,
        phone,
        col.display({
          id: "activity",
          // One line on a phone, where the column is narrow.
          header: () => <span className="whitespace-nowrap">Last activity</span>,
          meta: meta("lastActivity"),
          cell: ({ row }) => <Day at={row.original.lastActivityAt} now={now} />,
        }),
      ];
  }
}

/**
 * The People table: one row per person, or per owner record on the Owners
 * pill. A row opens their page.
 */
export function PeopleTable({
  rows,
  pill,
  now,
  searching,
}: {
  rows: PeopleListItem[];
  pill: PeoplePill | null;
  now: Date;
  /** A search or filter is on: an empty list means nobody matches. */
  searching: boolean;
}) {
  const router = useRouter();
  const columns = useMemo(() => columnsFor(pill, now, rows), [pill, now, rows]);
  const empty = searching || !pill ? null : EMPTY[pill];
  // Everyone lists people only, so a search for a business there says where it is.
  const tryWords = pill
    ? "Try a name, an email or a phone number."
    : "Try a name, an email or a phone number. Owner businesses are under Owners.";

  return (
    <AdminDataTable
      data={rows}
      columns={columns}
      onRowClick={(row) => router.push(row.href)}
      emptyTitle={empty?.title ?? "No one matches."}
      emptyDescription={empty?.description ?? tryWords}
    />
  );
}
