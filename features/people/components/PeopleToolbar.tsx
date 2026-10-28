"use client";

import type { ReactNode } from "react";
import { useQueryStates } from "nuqs";
import { ListTitle } from "@/shared/admin/components/glass";
import { FilterSearch, SegmentedPills } from "@/shared/admin/filters";
import { cn } from "@/shared/lib/utils/general-utils";
import {
  PEOPLE_FILTER_LABELS,
  PEOPLE_FILTERS,
  PEOPLE_PILL_LABELS,
  PEOPLE_PILLS,
  type PeoplePill,
} from "../domain/people";
import { peopleSearchParams } from "../searchParams";

type View = PeoplePill | "email" | null;

const VIEWS: { value: View; label: string }[] = [
  { value: null, label: "Everyone" },
  ...PEOPLE_PILLS.map((pill) => ({ value: pill, label: PEOPLE_PILL_LABELS[pill] })),
  // "Mailing list", so it can't be taken for the "Email list OK" filter.
  { value: "email", label: "Mailing list" },
];

/** A round on/off filter pill: soft glass with a hollow dot, a stronger glass with a filled one when on. */
function TogglePill({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full pl-3.5 pr-4 text-[13px] font-semibold transition-colors",
        on
          ? "bg-glass-strong text-foreground"
          : "bg-glass-inset text-muted-foreground hover:bg-glass-strong hover:text-foreground"
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-4 shrink-0 rounded-full border-[1.5px] transition-colors",
          on
            ? "border-foreground bg-foreground shadow-[inset_0_0_0_3px_var(--glass-solid)]"
            : "border-muted-foreground/60"
        )}
      />
      {label}
    </button>
  );
}

/**
 * The People toolbar (PORTALS 9.6): the title with a round gold + (New
 * person, which opens Add person), the search, then who to show (a pill per
 * role, or the email list) and the filters. `actions` sit on the right in
 * place of the search (the email list brings its own).
 */
export function PeopleToolbar({ actions }: { actions?: ReactNode }) {
  const [filters, setFilters] = useQueryStates(peopleSearchParams, {
    clearOnDefault: true,
    shallow: false,
  });
  const view: View = filters.list === "email" ? "email" : filters.role;
  const emailList = view === "email";

  return (
    <div className="flex flex-col gap-3 pb-4">
      {/* The search right after the +, as on Trips and Boats; the email list's buttons on the right. */}
      <div className="flex flex-wrap items-center gap-2.5">
        <ListTitle
          title="People"
          add={{
            label: "New person",
            onClick: () => void setFilters({ new: 1 }, { shallow: true }),
          }}
        />
        {emailList ? null : (
          <div className="flex min-w-[180px] flex-[1_1_180px]">
            <FilterSearch
              value={filters.search}
              onChange={(search) => void setFilters({ search, page: 1 })}
              placeholder="Search name, email or phone"
            />
          </div>
        )}
        {actions ? (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{actions}</div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
          <SegmentedPills
            label="Show"
            options={VIEWS}
            value={view}
            onChange={(next) =>
              void setFilters(
                next === "email"
                  ? { list: "email", role: null, search: "", page: 1 }
                  : { list: null, role: next, page: 1 }
              )
            }
          />
        </div>
        {emailList ? null : (
          <div
            role="group"
            aria-label="Filters"
            className="-mx-1 flex max-w-full gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]"
          >
            {PEOPLE_FILTERS.map((key) => (
              <TogglePill
                key={key}
                on={filters[key]}
                label={PEOPLE_FILTER_LABELS[key]}
                onClick={() => void setFilters({ [key]: !filters[key], page: 1 })}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
