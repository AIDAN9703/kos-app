"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { createColumnHelper, type ColumnDef } from "@tanstack/react-table";
import { UsersRound } from "lucide-react";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { Avatar, AvatarFallback, AvatarImage } from "@/shared/components/ui/avatar";
import { cn, formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { formatBps, pillKeyNumber, type PeoplePill, type PillKeyNumber } from "../domain/people";
import type { PaidBy, PeopleListItem, PortalUse } from "../people.types";
import { shortDate, telHref } from "./people-presentation";
import { PersonRoleChips, PersonTag } from "./PersonRoleChips";

const col = createColumnHelper<PeopleListItem>();
const usd = (cents: number) => formatCentsAsCurrency(cents, { showCents: false });

/** Hidden on phones: the person cell carries the phone there. */
const WIDE = { headerClassName: "hidden md:table-cell", cellClassName: "hidden md:table-cell" };

const PAID_BY: Record<PaidBy, { label: string; className: string }> = {
  DIRECT_DEPOSIT: { label: "Direct deposit", className: "text-foreground" },
  ZELLE: { label: "Zelle", className: "text-foreground" },
  NOT_SET: { label: "Not set", className: "font-medium text-destructive" },
};

const PORTAL: Record<PortalUse, string> = { USING: "Using", INVITED: "Invited", NONE: "—" };

const EMPTY: Record<string, { title: string; description: string }> = {
  guest: {
    title: "No guests yet.",
    description: "Guests show here once they book or ask about a trip.",
  },
  owner: { title: "No owners yet.", description: "Add one with the + button." },
  crew: {
    title: "No captains or crew yet.",
    description: "Make someone a captain or crew from their page.",
  },
  broker: { title: "No brokers yet.", description: "Add one with the + button." },
  staff: { title: "No staff yet.", description: "Add someone with the + button." },
};

/** Short quiet values (dates, "—"); kept on one line so a phone's narrow column doesn't split "Oct 28". */
function Muted({ children }: { children: React.ReactNode }) {
  return (
    <span className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">{children}</span>
  );
}

function Num({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("text-sm tabular-nums text-foreground", className)}>{children}</span>;
}

function PersonCell({ row }: { row: PeopleListItem }) {
  const phone = formatPhoneNumberForDisplay(row.phone) || null;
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
          <PersonRoleChips roles={row.roles} deactivated={row.deactivated}>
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

/** The columns each pill shows (PORTALS 9.6), the key number staying on phones. */
function columnsFor(pill: PeoplePill | null, now: Date): ColumnDef<PeopleListItem, unknown>[] {
  const key: PillKeyNumber = pillKeyNumber(pill);
  const meta = (k: PillKeyNumber) => (k === key ? undefined : WIDE);
  const person = col.display({
    id: "person",
    header: pill === "owner" ? "Owner" : pill === "broker" ? "Broker" : "Person",
    cell: ({ row }) => <PersonCell row={row.original} />,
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
      const p = formatPhoneNumberForDisplay(row.original.phone);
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
          cell: ({ row }) => (
            <Muted>{shortDate(row.original.guest?.lastTripAt ?? null, now) ?? "—"}</Muted>
          ),
        }),
      ];
    case "owner":
      return [
        person,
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
          id: "portal",
          header: "Portal",
          meta: WIDE,
          cell: ({ row }) =>
            row.original.keptByKos ? (
              <Muted>—</Muted>
            ) : (
              <Muted>{PORTAL[row.original.ownerInfo?.portal ?? "NONE"]}</Muted>
            ),
        }),
      ];
    case "crew":
      return [
        person,
        col.display({
          id: "as",
          header: "Captain or Crew",
          meta: WIDE,
          cell: ({ row }) => {
            const c = row.original.crewInfo;
            const words = [c?.captain ? "Captain" : null, c?.crew ? "Crew" : null].filter(Boolean);
            return <span className="text-sm text-foreground">{words.join(" · ") || "—"}</span>;
          },
        }),
        col.display({
          id: "next",
          header: "Next trip",
          meta: meta("nextTrip"),
          cell: ({ row }) => (
            <Muted>{shortDate(row.original.crewInfo?.nextTripAt ?? null, now) ?? "—"}</Muted>
          ),
        }),
        col.display({
          id: "month",
          header: "Trips this month",
          meta: WIDE,
          cell: ({ row }) => <Num>{row.original.crewInfo?.tripsThisMonth ?? 0}</Num>,
        }),
        col.display({
          id: "license",
          header: "License expires",
          meta: WIDE,
          cell: ({ row }) => {
            const at = row.original.crewInfo?.licenseExpiresAt ?? null;
            if (!at) return <Muted>—</Muted>;
            const soon = at.getTime() - now.getTime() < 60 * 86_400_000;
            return (
              <span
                className={cn(
                  "text-sm tabular-nums",
                  soon ? "font-medium text-warning" : "text-muted-foreground"
                )}
              >
                {shortDate(at, now)}
              </span>
            );
          },
        }),
      ];
    case "broker":
      return [
        person,
        col.display({
          id: "team",
          header: "Team or Outside",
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
          header: "Commission %",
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
        col.display({
          id: "access",
          header: "Admin or Broker",
          meta: WIDE,
          cell: ({ row }) => {
            const s = row.original.staffInfo;
            const words = [s?.admin ? "Admin" : null, s?.broker ? "Broker" : null].filter(Boolean);
            return <span className="text-sm text-foreground">{words.join(" · ") || "—"}</span>;
          },
        }),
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
          header: "2FA",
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
          header: "Last activity",
          meta: meta("lastActivity"),
          cell: ({ row }) => <Muted>{shortDate(row.original.lastActivityAt, now) ?? "—"}</Muted>,
        }),
      ];
  }
}

/** The People table: one row per person or owner record. A row opens their page. */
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
  const columns = useMemo(() => columnsFor(pill, now), [pill, now]);
  const empty = searching || !pill ? null : EMPTY[pill];

  return (
    <AdminDataTable
      data={rows}
      columns={columns}
      onRowClick={(row) => router.push(row.href)}
      emptyIcon={UsersRound}
      emptyTitle={empty?.title ?? "No one matches."}
      emptyDescription={empty?.description ?? "Try a name, an email or a phone number."}
    />
  );
}
