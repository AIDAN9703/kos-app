import { formatInTimeZone } from "date-fns-tz";
import { TEAM_TIMEZONE } from "@/features/inquiries/components/inquiry-presentation";

/** Where a customer came from (customer.source), in plain words. */
export function sourceLabel(source: string): string {
  if (source.startsWith("import:")) return `Imported (${source.slice("import:".length)})`;
  if (source.startsWith("legacy:")) return "From the old app";
  switch (source) {
    case "account":
      return "Signed up";
    case "booking":
      return "Booked online";
    case "inquiry":
      return "Asked a question";
    case "staff":
      return "Added by staff";
    default:
      return source.charAt(0).toUpperCase() + source.slice(1);
  }
}

/** "Oct 22, 2026" in the team's zone, the same on the server and in the browser. */
export function teamDate(at: Date): string {
  return formatInTimeZone(at, TEAM_TIMEZONE, "MMM d, yyyy");
}
