import { Download } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { GlassPanel } from "@/shared/admin/components/glass";

/**
 * Earnings' "Download a monthly statement" (PORTALS 9.12): pick a month that's
 * over and get the statement KOS emails on the 1st. A plain GET form, so it
 * works before any script loads. Shows only once there's a month to offer.
 */
export function StatementDownload({ months }: { months: { value: string; label: string }[] }) {
  if (months.length === 0) return null;
  return (
    <GlassPanel title="Download a monthly statement">
      <form action="/owner/earnings/statement" method="get" className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="statement-month" className="sr-only">
          Statement month
        </label>
        <select
          id="statement-month"
          name="month"
          defaultValue={months[0].value}
          className="h-11 min-w-0 flex-1 rounded-full bg-glass-inset px-5 text-sm font-medium text-foreground ring-1 ring-glass-border ring-inset sm:max-w-xs"
        >
          {months.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        <Button type="submit" size="lg" className="gap-2 rounded-full px-5">
          <Download aria-hidden className="size-4" />
          Download
        </Button>
      </form>
    </GlassPanel>
  );
}
