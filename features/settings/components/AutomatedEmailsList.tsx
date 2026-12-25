import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { emailSlug, type AutomatedEmailGroup } from "@/features/settings/domain/automated-emails";
import { GlassPanel } from "@/shared/admin/components/glass";

export const AUTOMATED_EMAILS_HREF = "/admin/settings/emails";

/** Settings > Automated emails: every email the app sends by itself, by who gets it; each opens its preview. */
export function AutomatedEmailsList({ groups }: { groups: AutomatedEmailGroup[] }) {
  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => (
        <GlassPanel key={group.to} title={group.to} flush>
          <ul className="flex flex-col">
            {group.emails.map((email) => (
              <li key={email.template} className="border-t border-glass-border">
                <Link
                  href={`${AUTOMATED_EMAILS_HREF}/${emailSlug(email.template)}`}
                  className="flex items-center gap-4 px-5 py-3 transition-colors hover:bg-glass-inset focus-visible:bg-glass-inset focus-visible:outline-none"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-x-4 sm:flex-row sm:items-baseline">
                    <span className="text-sm font-medium text-foreground sm:w-52 sm:shrink-0">
                      {email.title}
                    </span>
                    <span className="min-w-0 text-[13px] leading-5 text-muted-foreground">
                      {email.sent}
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </GlassPanel>
      ))}
    </div>
  );
}
