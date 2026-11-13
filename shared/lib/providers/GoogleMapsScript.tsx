"use client";

import Script from "next/script";
import { MAPS_READY_EVENT } from "@/shared/lib/google-maps/places";

/**
 * Loads the Google Maps JS API once for the whole app. `afterInteractive`
 * (not `beforeInteractive`) — in the App Router a beforeInteractive script
 * rendered inside <body> becomes a raw <script> in the React tree that
 * never executes on client renders (React warns loudly).
 *
 * `loading=async` is Google's recommended way to load it: the script only
 * sets up `google.maps.importLibrary`, and each consumer imports the
 * library it needs (the search map through its provider, the location
 * search through `loadPlaces`). The ready event tells `loadPlaces` it can.
 */
export default function GoogleMapsScript() {
  return (
    <Script
      id="google-maps-script"
      strategy="afterInteractive"
      src={`https://maps.googleapis.com/maps/api/js?key=${process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY}&loading=async`}
      onReady={() => {
        window.dispatchEvent(new Event(MAPS_READY_EVENT));
      }}
    />
  );
}
