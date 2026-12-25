"use client";

import { createContext, useContext, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createColumnHelper } from "@tanstack/react-table";
import { useQueryStates } from "nuqs";
import { BoatThumb } from "@/features/availability/components/FreeBoats";
import type { BoatsChangeResult } from "@/features/boats/boat-rates.types";
import type { BoatListItem, PaginatedBoatsResponse } from "@/features/boats/boat.types";
import { regionNameIn } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money";
import { boatSearchParams } from "../searchParams";
import { BoatChip, BoatStatusChip } from "./BoatChips";
import { BoatsBulkBar } from "./BoatsBulkBar";

const columnHelper = createColumnHelper<BoatListItem>();

/**
 * The boats ticked on this page of the list. A context, not a column's
 * argument: new columns on every tick would rebuild each cell and drop the
 * keyboard's place.
 */
const Ticks = createContext<{
  ticked: ReadonlySet<string>;
  /** Ticks or unticks one boat, or the whole page (null). */
  tick: (boatId: string | null, on: boolean) => void;
  all: boolean;
}>({ ticked: new Set(), tick: () => {}, all: false });

/** A boat's tick, or the page's in the header. The whole cell takes the click, so a near miss doesn't open the boat. */
function Tick({ boat }: { boat: BoatListItem | null }) {
  const { ticked, tick, all } = useContext(Ticks);
  return (
    <label
      className="absolute inset-0 flex cursor-pointer items-center pl-5"
      onClick={(e) => e.stopPropagation()}
    >
      <Checkbox
        checked={boat ? ticked.has(boat.id) : all}
        onCheckedChange={(on) => tick(boat?.id ?? null, on === true)}
        aria-label={boat ? `Select ${boat.name}` : "Select every boat on this page"}
      />
    </label>
  );
}

/**
 * A column a phone leaves out (it shows the boat and its status), at a set
 * width from md, so the columns stay put from page to page and the boat's
 * name takes what's left.
 */
const wide = (width: string) => ({
  headerClassName: cn("hidden md:table-cell", width),
  cellClassName: "hidden md:table-cell",
});

/**
 * The fleet. A row opens that boat's page, where it's edited or deleted.
 * Owner shows only when it says something about the boats the filters find
 * (`columns`, worked out over every page, so the columns stay put as you
 * page): for the KOS fleet alone it would say the same on every row. Each
 * boat's page names its owner, and the Owner filter finds an owner's boats.
 * With `canEdit`, rows can be ticked, and given a region or put live together
 * (BoatsBulkBar): only the boats on this page, so none is changed unseen.
 */
export function AdminBoatsTable({
  boats,
  columns: shown,
  regions,
  canEdit,
}: {
  boats: BoatListItem[];
  columns: PaginatedBoatsResponse["columns"];
  regions: RegionChoice[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [{ page }, setParams] = useQueryStates(boatSearchParams, {
    clearOnDefault: true,
    shallow: false,
  });
  const visibility = { tick: canEdit, owner: shown.owner };

  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<BoatsChangeResult["failed"]>([]);
  // Only what's on screen counts: a boat ticked, then paged or filtered away, isn't moved unseen.
  const chosen = boats.filter((b) => ticked.has(b.id));
  const selected = chosen.map((b) => b.id);
  const ticks = {
    ticked,
    tick: (boatId: string | null, on: boolean) => {
      const next = new Set(ticked);
      for (const id of boatId ? [boatId] : boats.map((b) => b.id)) {
        if (on) next.add(id);
        else next.delete(id);
      }
      setTicked(next);
    },
    all: selected.length === boats.length,
  };

  const columns = useMemo(
    () => [
      columnHelper.display({
        id: "tick",
        header: () => <Tick boat={null} />,
        meta: { headerClassName: "relative w-12", cellClassName: "relative w-12" },
        cell: ({ row }) => <Tick boat={row.original} />,
      }),
      columnHelper.accessor("name", {
        id: "boat",
        header: "Boat",
        cell: ({ row }) => {
          const boat = row.original;
          return (
            <div className="flex min-w-0 items-center gap-3">
              <BoatThumb
                image={boat.mainImage}
                sizes="40px"
                className="size-10 rounded-xl ring-1 ring-glass-border"
              />
              <div className="min-w-0">
                <div className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                  {boat.name}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {[
                    boat.lengthFt ? `${boat.lengthFt} ft` : null,
                    boat.capacity ? `${boat.capacity} guests` : null,
                    // Where it is: what staff go by to give it a region.
                    boat.locationLabel,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </div>
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("ownerName", {
        id: "owner",
        header: "Owner",
        meta: wide("md:w-60"),
        // The fleet's boats quiet, so an owner's boat stands out among them.
        cell: ({ row }) => {
          const boat = row.original;
          return boat.ownerIsHouse ? (
            <span className="line-clamp-1 text-sm text-muted-foreground">{boat.ownerName}</span>
          ) : (
            <span className="line-clamp-1 text-sm text-foreground/85">
              {boat.ownerName || "No owner"}
            </span>
          );
        },
      }),
      columnHelper.accessor("regionId", {
        header: "Region",
        meta: wide("md:w-36"),
        cell: (info) => {
          const id = info.getValue();
          return id ? (
            <span className="text-sm text-foreground/85">{regionNameIn(regions, id)}</span>
          ) : (
            <span className="text-sm text-muted-foreground">No region</span>
          );
        },
      }),
      columnHelper.accessor("fromCents", {
        header: "Cheapest rate",
        meta: {
          headerClassName: "hidden text-right sm:table-cell sm:w-36",
          cellClassName: "hidden text-right sm:table-cell",
        },
        cell: (info) => {
          const cents = info.getValue();
          return cents != null ? (
            <span className="text-sm font-semibold tabular-nums text-foreground">
              {formatCents(cents, { showZeroCents: false })}
            </span>
          ) : (
            <BoatChip tone="warning">No rate</BoatChip>
          );
        },
      }),
      columnHelper.accessor("active", {
        header: "Status",
        meta: { headerClassName: "md:w-48" },
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            <BoatStatusChip
              active={row.original.active}
              awaitingSetup={row.original.awaitingSetup}
            />
            {row.original.featured ? <BoatChip tone="neutral">Featured</BoatChip> : null}
          </div>
        ),
      }),
    ],
    [regions]
  );

  return (
    <Ticks.Provider value={ticks}>
      {canEdit && (selected.length > 0 || failed.length > 0) ? (
        <BoatsBulkBar
          boatIds={selected}
          hiddenIds={chosen.filter((b) => !b.active).map((b) => b.id)}
          regions={regions}
          failed={failed}
          onDone={(result) => {
            setFailed(result.failed);
            // What didn't change stays ticked, to try again once it's sorted out.
            setTicked(new Set(result.failed.map((f) => f.boatId)));
            // The whole page changed, and may have left the filter's list: back to the first page.
            if (page > 1 && result.changed === boats.length) void setParams({ page: 1 });
            else router.refresh();
          }}
          onClear={() => {
            setFailed([]);
            setTicked(new Set());
          }}
        />
      ) : null}
      <AdminDataTable
        data={boats}
        columns={columns}
        columnVisibility={visibility}
        onRowClick={(boat) => router.push(`/admin/boats/${boat.id}`)}
        emptyTitle="No boats found"
        emptyDescription="Try a different search or view, or add a new boat."
      />
    </Ticks.Provider>
  );
}
