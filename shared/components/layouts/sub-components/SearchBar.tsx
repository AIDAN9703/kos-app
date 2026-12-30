"use client";

import { useRef, useState } from "react";
import {
  usePathname,
  useRouter,
  useSearchParams,
  type ReadonlyURLSearchParams,
} from "next/navigation";
import { Minus, Plus, Search } from "lucide-react";
import {
  PlacesAutocomplete,
  type PickedPlace,
  type PlacesAutocompleteHandle,
} from "@/shared/components/ui/places-autocomplete";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { parseNumberParam, parseStringParam } from "@/shared/lib/utils/search-params-utils";
import { cn } from "@/shared/lib/utils/general-utils";

interface SearchBarProps {
  /**
   * "hero" is the big pill on the home page's photo. "bar" is the same pill
   * at the top bar's height: in the site's top bar, and on the home page once
   * the hero's search has docked.
   */
  size?: "hero" | "bar";
}

const RESULTS_PATH = "/boats/search";
/** The URL's place: its name and the box searched, or its region. A new place replaces either. */
const PLACE_KEYS = [
  "near",
  "ne_lat",
  "ne_lng",
  "sw_lat",
  "sw_lng",
  "zoom_level",
  "region",
] as const;
/** The most guests the stepper goes to; past it, people filter on the results page. */
const MAX_GUESTS = 30;

/** The location input with no box of its own: the pill around it is the box. */
const bareInput =
  "w-full border-0 bg-transparent p-0 text-black outline-none placeholder:text-slate-500";
const stepper =
  "flex size-9 items-center justify-center rounded-full bg-secondary text-secondary-foreground transition-colors hover:bg-secondary-hover disabled:opacity-40";

/**
 * The search as the results page has it now (its place's name, its group
 * size), and how to open the results for a new one.
 */
type BoatSearch = {
  near: string;
  guests: number;
  /** `place`: a new one, "none" to search everywhere, or "same" to leave it as it is. */
  search: (place: PickedPlace | "none" | "same", group: number) => void;
};

/**
 * Opens the results for a search. `kept` is the results page's own URL, whose
 * other filters a new search keeps; with null the search starts clean.
 */
function useOpenResults(kept: ReadonlyURLSearchParams | null): BoatSearch["search"] {
  const router = useRouter();
  return function search(place, group) {
    const params = new URLSearchParams(kept?.toString() ?? "");
    if (place !== "same") PLACE_KEYS.forEach((key) => params.delete(key));
    if (typeof place === "object") {
      params.set("near", place.label);
      params.set("ne_lat", String(place.bounds.ne_lat));
      params.set("ne_lng", String(place.bounds.ne_lng));
      params.set("sw_lat", String(place.bounds.sw_lat));
      params.set("sw_lng", String(place.bounds.sw_lng));
      params.set("zoom_level", "13");
    }
    if (group > 0) params.set("passengers", String(group));
    else params.delete("passengers");
    params.set("page", "1");
    router.push(`${RESULTS_PATH}?${params.toString()}`);
  };
}

/** The search read from the URL: the results page's own, a clean one anywhere else. */
function useUrlSearch(): BoatSearch {
  const searchParams = useSearchParams();
  const onResults = usePathname() === RESULTS_PATH;
  const search = useOpenResults(onResults ? searchParams : null);
  return {
    near: (onResults && parseStringParam(searchParams.get("near"))) || "",
    guests: (onResults && parseNumberParam(searchParams.get("passengers"))) || 0,
    search,
  };
}

/**
 * The site's one search, where the page may be the results: it starts from
 * the search already made there. It reads the URL, so put it in a Suspense of
 * its own: without one, the whole boundary around it leaves the page's first
 * HTML and renders in the browser.
 */
export default function SearchBar(props: SearchBarProps) {
  return <SearchPill {...props} current={useUrlSearch()} />;
}

/**
 * The same search on a page that is never the results (the home page). It
 * doesn't read the URL, so it is in the page's first HTML with the rest.
 */
export function NewSearchBar(props: SearchBarProps) {
  const search = useOpenResults(null);
  return <SearchPill {...props} current={{ near: "", guests: 0, search }} />;
}

/**
 * A pill in two parts, where and who, then a Search button. It waits for its
 * button, so the group can be set after the place, and searching with nothing
 * filled in opens the whole fleet.
 */
function SearchPill({ size = "hero", current }: SearchBarProps & { current: BoatSearch }) {
  const bar = size === "bar";
  const field = useRef<PlacesAutocompleteHandle>(null);
  /** The place picked since the last search. */
  const [place, setPlace] = useState<PickedPlace | null>(null);
  /** What's been typed in Where since the last search; null while it's untouched. */
  const [typed, setTyped] = useState<string | null>(null);
  /** 0 is any size of group. */
  const [guests, setGuests] = useState(current.guests);
  /** Search was pressed on typed text: the suggestion being picked runs the search when it lands. */
  const searchOnPick = useRef(false);

  // The results changed under the bar (a new search, a chip removed): start from them again.
  const made = `${current.near}|${current.guests}`;
  const [seen, setSeen] = useState(made);
  if (made !== seen) {
    setSeen(made);
    setPlace(null);
    setTyped(null);
    setGuests(current.guests);
  }

  function submit() {
    if (place) return current.search(place, guests);
    if (typed === null) return current.search("same", guests);
    if (typed.trim() === "") return current.search("none", guests);
    // Typed but not picked: search the first suggestion. With none, the field says so and nothing opens.
    searchOnPick.current = true;
    field.current?.pickTyped();
  }

  const partName = cn(
    "block text-xs leading-4 font-bold text-primary transition-all duration-300",
    bar && "h-0 overflow-hidden opacity-0"
  );

  return (
    <form
      role="search"
      className={cn(
        "relative flex w-full items-center rounded-full border bg-white transition-[height,box-shadow] duration-300",
        bar
          ? "h-12 border-gray-300"
          : "h-[60px] border-gray-200 shadow-[0_8px_28px_-10px_rgba(15,30,45,0.3)] sm:h-[68px]"
      )}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {/* The whole part is the click target; the list hangs from the pill, not from the input. */}
      <div
        className={cn(
          "flex h-full min-w-0 flex-1 cursor-text flex-col justify-center rounded-full pr-3 transition-colors hover:bg-primary/[0.04]",
          bar ? "pl-5" : "pl-6 sm:pl-8"
        )}
        onClick={() => field.current?.focus()}
      >
        <span className={partName}>Where</span>
        <PlacesAutocomplete
          handle={field}
          areasOnly
          value={current.near}
          onPick={(picked) => {
            setPlace(picked);
            if (!searchOnPick.current) return;
            searchOnPick.current = false;
            current.search(picked, guests);
          }}
          onEdit={(text) => {
            searchOnPick.current = false;
            setPlace(null);
            setTyped(text);
          }}
          placeholder="Search destinations"
          ariaLabel="Where"
          className="w-full"
          inputClassName={cn(
            bareInput,
            "h-6",
            bar ? "text-sm sm:text-[15px]" : "text-[15px] sm:text-base"
          )}
          listClassName="right-auto mt-3 w-[26rem] max-w-[calc(100vw-2rem)] rounded-3xl p-2"
        />
      </div>

      <span aria-hidden className="hidden h-8 w-px shrink-0 bg-gray-200 sm:block" />

      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              "hidden h-full shrink-0 flex-col justify-center rounded-full text-left transition-colors hover:bg-primary/[0.04] sm:flex",
              bar ? "w-32 px-5" : "w-40 px-6 lg:w-44"
            )}
          >
            <span className={partName}>Who</span>
            <span
              className={cn(
                "block h-6 leading-6",
                bar ? "text-sm sm:text-[15px]" : "text-[15px] sm:text-base",
                guests > 0 ? "text-black" : "text-slate-500"
              )}
            >
              {guests > 0 ? `${guests} guest${guests === 1 ? "" : "s"}` : "Add guests"}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" sideOffset={12} className="w-64 rounded-3xl p-5">
          <div className="flex items-center justify-between gap-4">
            <span className="text-[15px] font-semibold text-primary">Guests</span>
            <span className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setGuests((n) => Math.max(n - 1, 0))}
                disabled={guests === 0}
                aria-label="Fewer guests"
                className={stepper}
              >
                <Minus className="size-4" aria-hidden />
              </button>
              <span
                className="w-6 text-center text-base font-semibold tabular-nums"
                aria-live="polite"
              >
                {guests}
              </span>
              <button
                type="button"
                onClick={() => setGuests((n) => Math.min(n + 1, MAX_GUESTS))}
                disabled={guests === MAX_GUESTS}
                aria-label="More guests"
                className={stepper}
              >
                <Plus className="size-4" aria-hidden />
              </button>
            </span>
          </div>
        </PopoverContent>
      </Popover>

      <button
        type="submit"
        className={cn(
          "flex shrink-0 items-center justify-center gap-2 rounded-full bg-primary font-semibold text-white transition-all duration-300 hover:bg-primary-hover",
          bar
            ? "m-1.5 h-9 px-4 text-sm sm:px-5"
            : "m-2 size-11 text-base sm:h-[52px] sm:w-auto sm:px-7"
        )}
        aria-label="Search"
      >
        <Search size={bar ? 18 : 20} aria-hidden />
        <span className="hidden sm:inline">Search</span>
      </button>
    </form>
  );
}
