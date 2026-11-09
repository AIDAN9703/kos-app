import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ProfileCompletionItem } from "../../profile.types";
import { ProfileCard } from "../ProfileCard";

/** What's left to finish the profile, with a bar at the real share done. Hidden once it's all done. */
export function ProfileCompletion({ items }: { items: ProfileCompletionItem[] }) {
  const done = items.filter((i) => i.done).length;
  if (done === items.length) return null;
  const percent = Math.round((done / items.length) * 100);

  return (
    <ProfileCard
      id="finish-profile"
      title="Finish your profile"
      aside={`${done} of ${items.length} done`}
    >
      <div
        role="progressbar"
        aria-label="Profile finished"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1.5 overflow-hidden rounded-full bg-slate-100"
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
      </div>
      <ul className="mt-3">
        {items
          .filter((item) => !item.done)
          .map((item) => (
            <li key={item.key} className="border-t border-slate-200/80 first:border-t-0">
              <Link
                href={item.href}
                className="group flex min-h-11 items-center justify-between gap-2 text-[15px] text-slate-800 transition-colors hover:text-primary"
              >
                {item.label}
                <ChevronRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </li>
          ))}
      </ul>
    </ProfileCard>
  );
}
