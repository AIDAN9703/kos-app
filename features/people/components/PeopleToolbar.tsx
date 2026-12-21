"use client";

import { useQueryStates } from "nuqs";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { useAdminCan } from "@/shared/admin/components/AdminAccess";
import { ListTitle } from "@/shared/admin/components/glass";
import {
  FilterChips,
  FilterPopover,
  FilterSearch,
  SegmentedPills,
  type FilterChipItem,
} from "@/shared/admin/filters";
import { Checkbox } from "@/shared/components/ui/checkbox";
import {
  PEOPLE_FILTER_LABELS,
  PEOPLE_FILTERS,
  PEOPLE_PILL_LABELS,
  PEOPLE_PILLS,
  peopleFiltersFor,
  type PeopleFilter,
  type PeoplePill,
} from "../domain/people";
import { peopleSearchParams } from "../searchParams";
import { mayAny } from "@/shared/lib/constants/navigation-data";

type View = PeoplePill | "email" | null;

const VIEWS: { value: View; label: string }[] = [
  { value: null, label: "Everyone" },
  ...PEOPLE_PILLS.map((pill) => ({ value: pill, label: PEOPLE_PILL_LABELS[pill] })),
  // "Mailing list", so it can't be taken for the "Email list OK" filter.
  { value: "email", label: "Mailing list" },
];

/** What each filter keeps, under its name in the Filters popover. */
const FILTER_HINTS: Record<PeopleFilter, string> = {
  emailOk: "Agreed to marketing email",
  textsOk: "Agreed to texts and never replied STOP",
  hasLogin: "Can sign in to the website or a portal",
  deactivated: "Can't sign in any more",
};

/**
 * The People toolbar (PORTALS 9.6), in the list pages' order: the title with
 * a round gold + (New person, which opens Add person; New owner on the
 * Owners pill, which opens the New owner sheet; none for staff who can't
 * add anyone, `canAdd`), the search, who to
 * show (a pill per role, or the mailing list), then Filters with only the
 * filters that apply to the pill, the ones on as chips under the row. On
 * the mailing list the search reads the contacts (the same ?search=), and
 * its own toolbar under this one holds its pills, Filters and actions.
 */
export function PeopleToolbar({ canAdd = true }: { canAdd?: boolean }) {
  const [filters, setFilters] = useQueryStates(peopleSearchParams, {
    clearOnDefault: true,
    shallow: false,
  });
  const view: View = filters.list === "email" ? "email" : filters.role;
  const emailList = view === "email";
  // Each pill only for a role whose page it is: People's for those who read People, the
  // mailing list for those who send campaigns (Marketing has only that one).
  const may = useAdminCan();
  const views = VIEWS.filter(({ value }) =>
    mayAny(may, value === "email" ? ADMIN_PAGE_ACCESS.emailList : ADMIN_PAGE_ACCESS.people)
  );
  const applicable = emailList ? [] : peopleFiltersFor(filters.role);

  const off = Object.fromEntries(PEOPLE_FILTERS.map((key) => [key, false])) as Record<
    PeopleFilter,
    boolean
  >;
  const chips: FilterChipItem[] = applicable
    .filter((key) => filters[key])
    .map((key) => ({
      key,
      label: PEOPLE_FILTER_LABELS[key],
      onRemove: () => void setFilters({ [key]: false, page: 1 }),
    }));
  const clearAll = () => void setFilters({ ...off, page: 1 });

  return (
    <div className="flex flex-col gap-3 pb-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <ListTitle
          title="People"
          add={
            canAdd
              ? {
                  label: view === "owner" ? "New owner" : "New person",
                  onClick: () => void setFilters({ new: 1 }, { shallow: true }),
                }
              : undefined
          }
        />
        {/* The email list's own search is the same ?search=, so the field stays put on every pill. */}
        <div className="flex min-w-[180px] max-w-md flex-[1_1_180px]">
          <FilterSearch
            value={filters.search}
            onChange={(search) => void setFilters({ search, page: 1 })}
            placeholder={emailList ? "Search name or email" : "Search people"}
          />
        </div>
        {/* On a phone the pills share a row with Filters (as on Trips); from sm they sit in this one. */}
        <div className="flex min-w-0 basis-full items-center gap-2 sm:basis-auto">
          {/* flex-1: Filters keeps the row's end; the pills scroll in their own track. */}
          <div className="flex min-w-0 flex-1">
            {/* One pill alone (Marketing's Mailing list) is no choice: no pills. */}
            {views.length > 1 ? (
              <SegmentedPills
                label="Show"
                options={views}
                value={view}
                onChange={(next) => {
                  // A filter the next pill doesn't use is cleared, so nothing hidden narrows the list.
                  const keep = next === "email" ? [] : peopleFiltersFor(next);
                  const cleared = Object.fromEntries(
                    PEOPLE_FILTERS.filter((key) => !keep.includes(key)).map((key) => [key, false])
                  );
                  void setFilters(
                    next === "email"
                      ? { ...cleared, list: "email", role: null, search: "", page: 1 }
                      : { ...cleared, list: null, role: next, page: 1 }
                  );
                }}
              />
            ) : null}
          </div>
          {applicable.length > 0 ? (
            <FilterPopover activeCount={chips.length} onClearAll={clearAll}>
              <div
                role="group"
                aria-label="Show only"
                className="flex flex-col gap-1 sm:col-span-2"
              >
                <p className="px-2 pb-1 text-[13px] font-medium text-foreground/85">Show only</p>
                {applicable.map((key) => (
                  <label
                    key={key}
                    className="flex cursor-pointer items-start gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-glass-inset"
                  >
                    <Checkbox
                      checked={filters[key]}
                      onCheckedChange={(checked) =>
                        void setFilters({ [key]: checked === true, page: 1 })
                      }
                      className="mt-0.5"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground">
                        {PEOPLE_FILTER_LABELS[key]}
                      </span>
                      <span className="block text-[13px] text-muted-foreground">
                        {FILTER_HINTS[key]}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </FilterPopover>
          ) : null}
        </div>
      </div>
      <FilterChips chips={chips} onClearAll={clearAll} />
    </div>
  );
}
