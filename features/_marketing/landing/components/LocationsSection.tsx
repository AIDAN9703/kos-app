import { getPlaces } from "@/features/search/places.data";
import LocationsCarousel from "./LocationsCarousel";

/** Our own photos of a place, by its name. A place without one shows one of its boats. */
const PHOTOS: Partial<Record<string, string>> = {
  Miami: "/images/locations/miami.jpg",
  "Fort Lauderdale": "/images/locations/fort-lauderdale.png",
  Naples: "/images/locations/naples.jpg",
  "West Palm Beach": "/images/locations/west-palm.jpg",
  Connecticut: "/images/locations/conneticut.jpg",
  Bahamas: "/images/locations/bahamas.jpg",
  "Dominican Republic": "/images/locations/dominican-republic.jpg",
};

/** Explore Destinations: the places with live boats, the ones the menu lists. Left out when there are none. */
export default async function LocationsSection() {
  const places = await getPlaces();
  if (places.length === 0) return null;
  return (
    <LocationsCarousel
      places={places.map((place) => ({ ...place, photo: PHOTOS[place.label] ?? place.photo }))}
    />
  );
}
