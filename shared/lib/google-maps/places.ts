/**
 * Google's Places library, loaded once for the whole app.
 *
 * The Maps script (GoogleMapsScript) loads after the page is interactive and
 * announces itself with MAPS_READY_EVENT; `loadPlaces` waits for that if it
 * has to, so nothing polls for `window.google`.
 */

/** Fired on `window` once the Maps script has loaded. */
export const MAPS_READY_EVENT = "google-maps-ready";

/** The map style every map on the site uses (a Google Cloud map id). */
export const MAP_ID = "20b5a35bbeb964a1";

let places: Promise<google.maps.PlacesLibrary> | null = null;

export function loadPlaces(): Promise<google.maps.PlacesLibrary> {
  places ??= new Promise<google.maps.PlacesLibrary>((resolve, reject) => {
    const load = () =>
      google.maps
        .importLibrary("places")
        .then((library) => resolve(library as google.maps.PlacesLibrary), reject);
    // Not there until the script has run, whatever the types say.
    if (typeof window.google?.maps?.importLibrary === "function") load();
    else window.addEventListener(MAPS_READY_EVENT, load, { once: true });
  });
  // A failed load isn't kept: the next call tries again.
  places.catch(() => {
    places = null;
  });
  return places;
}
