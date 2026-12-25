"use client";

import { useCallback, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { loadPlaces } from "@/shared/lib/google-maps/places";
import { SUPPORTED_LOCATION_COUNTRIES } from "@/shared/lib/constants/map-constants";
import { cn } from "@/shared/lib/utils/general-utils";
import { fieldClass } from "./input";

/** A place picked from the suggestions. */
export interface PickedPlace {
  /** An area as Google writes it out ("Miami Beach, FL, USA"); a marina by its name and town. */
  label: string;
  location: { lat: number; lng: number };
  /** The area to search: the place's own outline, or a box around its point. */
  bounds: { ne_lat: number; ne_lng: number; sw_lat: number; sw_lng: number };
}

/** What a parent can ask of the field (through `handle`). */
export interface PlacesAutocompleteHandle {
  /**
   * Picks a place for the text as typed: the highlighted suggestion, or the
   * first one when they're still on their way. With none, the field says the
   * place wasn't found and nothing is picked.
   */
  pickTyped: () => void;
  focus: () => void;
}

type Prediction = google.maps.places.PlacePrediction;

/** Suggestions start at this many letters, and wait this long after the last keystroke. */
const MIN_LETTERS = 2;
const TYPING_PAUSE_MS = 180;
const MAX_SUGGESTIONS = 5;
/** How long a search waits for Google: its script may never load (an ad blocker). */
const ANSWER_WAIT_MS = 5000;
/** A place with no outline of its own (a marina, an address) is searched this far around its point, in degrees. */
const POINT_REACH = 0.12;

/**
 * A marina, a business or a street by its name and town ("Miami Beach Marina,
 * Miami Beach"): Google writes a marina out as its street address, which is
 * no name a guest knows it by. Null for a town, which is its own name.
 */
export function nameAndTown(
  name: string | undefined,
  address: readonly { longText: string | null; types: readonly string[] }[]
): string | null {
  const town = ["locality", "postal_town", "administrative_area_level_1"]
    .map((type) => address.find((part) => part.types.includes(type))?.longText)
    .find(Boolean);
  if (!name || name === town) return null;
  return town ? `${name}, ${town}` : name;
}

/** The answer, or an error when it takes too long. */
function inTime<T>(answer: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error("Google took too long to answer")), ANSWER_WAIT_MS);
    answer.then(resolve, reject);
  });
}

/**
 * A location field with Google's place suggestions under it: a real
 * combobox, so arrows move through the list, Enter picks, Escape closes,
 * and a screen reader hears all of it.
 *
 * The list is placed against the nearest positioned ancestor. By default
 * that is the field's own wrapper; pass a `className` without `relative`
 * to hang it from something wider (the home search's whole pill).
 */
export function PlacesAutocomplete({
  value = "",
  onPick,
  onEdit,
  onChosen,
  handle,
  areasOnly = false,
  placeholder = "Search location...",
  ariaLabel = "Search for a location",
  className = "relative w-full",
  inputClassName,
  listClassName,
}: {
  /** The text to start from, e.g. the place already being searched. A new value replaces what was typed. */
  value?: string;
  onPick: (place: PickedPlace) => void;
  /** The text was typed in, to this: a pick made before it no longer stands. */
  onEdit?: (text: string) => void;
  /** A suggestion was chosen: its name, at once. onPick follows with its point, once Google gives it. */
  onChosen?: (text: string) => void;
  handle?: React.Ref<PlacesAutocompleteHandle>;
  /**
   * A guest's search: only cities, regions and countries, in the countries
   * KOS sails in. Without it, any marina, business or address, anywhere: a
   * boat can be somewhere KOS doesn't run trips yet.
   */
  areasOnly?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  /** The wrapper. */
  className?: string;
  /** Replaces the input's look (by default, the look every form control shares). */
  inputClassName?: string;
  /** Added to the suggestions list, to size or place it. */
  listClassName?: string;
}) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  /** One billing session runs from the first keystroke to a pick. */
  const session = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  /** Counts lookups, so a slow answer to an old keystroke is dropped. */
  const lookup = useRef(0);

  const [query, setQuery] = useState(value);
  const [suggestions, setSuggestions] = useState<Prediction[]>([]);
  /** The text the suggestions answer; null when there are none to go by. */
  const [suggestedFor, setSuggestedFor] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState(0);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  /** A search was asked for the text, and Google knows no such place. */
  const [notFound, setNotFound] = useState(false);

  // A new starting value (the search moved to another place) replaces the text.
  const [seenValue, setSeenValue] = useState(value);
  if (value !== seenValue) {
    setSeenValue(value);
    setQuery(value);
    setNotFound(false);
  }

  const suggest = useCallback(
    async (text: string): Promise<Prediction[]> => {
      const places = await loadPlaces();
      session.current ??= new places.AutocompleteSessionToken();
      const found = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: text,
        sessionToken: session.current,
        ...(areasOnly
          ? {
              includedPrimaryTypes: ["(regions)"],
              includedRegionCodes: [...SUPPORTED_LOCATION_COUNTRIES],
            }
          : null),
      });
      return found.suggestions
        .flatMap((s) => (s.placePrediction ? [s.placePrediction] : []))
        .slice(0, MAX_SUGGESTIONS);
    },
    [areasOnly]
  );

  // Look places up a moment after the typing stops.
  const [typed, setTyped] = useState<string | null>(null);
  useEffect(() => {
    if (typed === null || typed.trim().length < MIN_LETTERS) return;
    const id = ++lookup.current;
    const timer = setTimeout(async () => {
      try {
        const found = await suggest(typed);
        if (id !== lookup.current) return;
        setSuggestions(found);
        setSuggestedFor(typed);
        setHighlighted(0);
        setFailed(false);
      } catch (error) {
        if (id !== lookup.current) return;
        console.error("Place suggestions failed:", error);
        setSuggestions([]);
        setSuggestedFor(null);
        setFailed(true);
      }
    }, TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed, suggest]);

  function edit(text: string) {
    setQuery(text);
    setTyped(text);
    setOpen(true);
    setNotFound(false);
    if (text.trim().length < MIN_LETTERS) {
      lookup.current++;
      setSuggestions([]);
      setSuggestedFor(null);
    }
    onEdit?.(text);
  }

  async function pick(prediction: Prediction) {
    lookup.current++;
    setOpen(false);
    setFailed(false);
    setSuggestions([]);
    setSuggestedFor(null);
    setQuery(prediction.text.text);
    onChosen?.(prediction.text.text);
    try {
      const place = prediction.toPlace();
      await place.fetchFields({
        fields: ["formattedAddress", "addressComponents", "location", "viewport"],
      });
      session.current = null;
      if (!place.location) throw new Error("The place has no location");
      const location = place.location.toJSON();
      const outline = place.viewport?.toJSON();
      const label =
        (areasOnly
          ? null
          : nameAndTown(prediction.mainText?.text, place.addressComponents ?? [])) ??
        place.formattedAddress ??
        prediction.text.text;
      setQuery(label);
      onPick({
        label,
        location,
        bounds: outline
          ? {
              ne_lat: outline.north,
              ne_lng: outline.east,
              sw_lat: outline.south,
              sw_lng: outline.west,
            }
          : {
              ne_lat: location.lat + POINT_REACH,
              ne_lng: location.lng + POINT_REACH,
              sw_lat: location.lat - POINT_REACH,
              sw_lng: location.lng - POINT_REACH,
            },
      });
    } catch (error) {
      console.error("Place details failed:", error);
      setFailed(true);
      setOpen(true);
    }
  }

  async function pickTyped() {
    let chosen = suggestions[highlighted];
    // The suggestions for this text aren't in yet: ask for them now.
    if (suggestedFor !== query) {
      const id = ++lookup.current;
      try {
        [chosen] = await inTime(suggest(query));
      } catch (error) {
        if (id !== lookup.current) return;
        console.error("Place suggestions failed:", error);
        setFailed(true);
        return showMessage();
      }
      // Something else was typed or picked while it looked.
      if (id !== lookup.current) return;
    }
    if (chosen) return pick(chosen);
    setFailed(false);
    setNotFound(true);
    showMessage();
  }

  /** Back in the field, with the message under it instead of suggestions. */
  function showMessage() {
    setSuggestions([]);
    input.current?.focus();
    setOpen(true);
  }

  useImperativeHandle(handle, () => ({
    pickTyped: () => void pickTyped(),
    focus: () => input.current?.focus(),
  }));

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") return setOpen(false);
    if (suggestions.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlighted((i) => (i + step + suggestions.length) % suggestions.length);
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      void pick(suggestions[highlighted] ?? suggestions[0]);
    }
  }

  const showList = open && (suggestions.length > 0 || failed || notFound);

  return (
    <div className={className}>
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={
          showList && suggestions[highlighted] ? `${listId}-${highlighted}` : undefined
        }
        autoComplete="off"
        placeholder={placeholder}
        value={query}
        onChange={(event) => edit(event.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className={inputClassName ?? cn(fieldClass, "h-11 py-1")}
      />

      {showList ? (
        // Themed like a Select's list, so it's right on the site and in the dark admin.
        <div
          className={cn(
            "absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-card border bg-popover p-1.5 text-popover-foreground shadow-overlay",
            listClassName
          )}
        >
          {failed || notFound ? (
            <p role="status" className="px-2.5 py-2 text-sm text-muted-foreground">
              {failed
                ? "Place search isn't answering. Try again in a moment."
                : "We couldn't find that place. Try a city or town nearby."}
            </p>
          ) : (
            <ul id={listId} role="listbox" aria-label="Places">
              {suggestions.map((prediction, index) => (
                <li
                  key={prediction.placeId}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === highlighted}
                  // Keeps the input focused, so the list doesn't close before the click lands.
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setHighlighted(index)}
                  onClick={() => void pick(prediction)}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left",
                    index === highlighted && "bg-accent text-accent-foreground"
                  )}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.06]">
                    <MapPin className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">
                      {prediction.mainText?.text ?? prediction.text.text}
                    </span>
                    {prediction.secondaryText ? (
                      <span className="block truncate text-xs text-muted-foreground">
                        {prediction.secondaryText.text}
                      </span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1 border-t px-2.5 pt-1.5 pb-0.5 text-right text-xs text-muted-foreground">
            Powered by Google
          </p>
        </div>
      ) : null}
    </div>
  );
}
