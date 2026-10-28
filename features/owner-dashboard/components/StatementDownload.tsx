"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";

/**
 * Earnings' "Download a monthly statement" (PORTALS 9.12): pick a month that's
 * over and get the statement KOS emails on the 1st. A plain GET form; the
 * month rides in a hidden input, so Download works with the newest month
 * even before any script loads. Shows only once there's a month to offer.
 */
export function StatementDownload({ months }: { months: { value: string; label: string }[] }) {
  const [month, setMonth] = useState(months[0]?.value ?? "");
  if (months.length === 0) return null;
  return (
    <GlassPanel title="Download a monthly statement">
      <form
        action="/owner/earnings/statement"
        method="get"
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        <input type="hidden" name="month" value={month} />
        <Field label="Month" htmlFor="statement-month" className="sm:w-64">
          <Select value={month} onValueChange={setMonth}>
            <SelectTrigger id="statement-month">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {months.map((m) => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Button type="submit" className="h-10 gap-2 rounded-full px-5 font-semibold">
          <Download aria-hidden />
          Download
        </Button>
      </form>
    </GlassPanel>
  );
}
