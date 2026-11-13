/**
 * The amenities the search filters by (`?features=sound,shade`).
 *
 * A boat's features are free text: owners and staff write their own ("Premium
 * sound system with Bluetooth", "Swim platform with ladder"). So an amenity
 * is found by the words boats use for it, anywhere in a feature, in any case,
 * never by an exact label. A boat matches an amenity when one of its features
 * has one of the words; with several amenities picked it must match each.
 */
export const SEARCH_AMENITIES = [
  { id: "sound", label: "Sound system", words: ["bluetooth", "sound system", "stereo", "speaker"] },
  { id: "ac", label: "Air conditioning", words: ["air-condition", "air condition", "a/c"] },
  { id: "kitchen", label: "Kitchen", words: ["galley", "kitchen"] },
  { id: "bathroom", label: "Bathroom", words: ["bathroom", "restroom"] },
  { id: "shower", label: "Shower", words: ["shower"] },
  { id: "cabins", label: "Cabins", words: ["cabin", "stateroom"] },
  { id: "flybridge", label: "Flybridge", words: ["flybridge"] },
  { id: "sunpads", label: "Sun pads", words: ["sunpad", "sun pad", "sun lounge", "sunbed"] },
  { id: "shade", label: "Shade", words: ["shade", "bimini", "hardtop", "sunroof"] },
  { id: "swim", label: "Swim platform", words: ["swim platform", "swim ladder"] },
  { id: "cooler", label: "Cooler", words: ["cooler"] },
  {
    id: "toys",
    label: "Water toys",
    words: ["water toy", "floating mat", "lily pad", "paddle", "snorkel", "tubing", "jet ski"],
  },
  { id: "fishing", label: "Fishing gear", words: ["fishing", "live well", "rod holder"] },
  { id: "grill", label: "Grill", words: ["grill", "bbq", "barbecue"] },
] as const;

type SearchAmenity = (typeof SEARCH_AMENITIES)[number];

/** The amenity an id from the URL names, or undefined for one the search doesn't know. */
export function searchAmenity(id: string): SearchAmenity | undefined {
  return SEARCH_AMENITIES.find((amenity) => amenity.id === id);
}
