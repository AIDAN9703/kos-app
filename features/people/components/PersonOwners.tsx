import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import type { PersonPageVM } from "../people.types";

/** The owners they're in, each opening the owner face. */
export function PersonOwners({ owners }: { owners: PersonPageVM["owners"] }) {
  return (
    <GlassPanel title="Owner of">
      <ul className="-mx-2">
        {owners.map((o) => (
          <li key={o.accountId}>
            <Link
              href={`/admin/people/owners/${o.accountId}`}
              className="flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-glass-inset"
            >
              <span className="min-w-0 flex-1 truncate text-sm text-foreground">{o.accountName}</span>
              <span className="text-xs text-muted-foreground">
                {o.role === "OWNER" ? "Owner" : "Manager"} · {o.boatCount} {o.boatCount === 1 ? "boat" : "boats"}
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </GlassPanel>
  );
}
