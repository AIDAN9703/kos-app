import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ProfileCompletionItem } from "../../profile.types";
import { ProfileCard } from "../ProfileCard";

/** What's left to finish the profile, one ruled row each. Hidden once it's all done. */
export function ProfileCompletion({ items }: { items: ProfileCompletionItem[] }) {
  const done = items.filter((i) => i.done).length;
  if (done === items.length) return null;

  return (
    <ProfileCard
      id="finish-profile"
      title="Finish your profile"
      aside={`${done} of ${items.length} done`}
    >
      <ul className="divide-y divide-border border-y border-border">
        {items
          .filter((item) => !item.done)
          .map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                className="flex h-14 items-center justify-between gap-2 text-body hover:underline"
              >
                {item.label}
                <ChevronRight
                  aria-hidden
                  className="size-5 shrink-0 text-muted-foreground"
                  strokeWidth={1.75}
                />
              </Link>
            </li>
          ))}
      </ul>
    </ProfileCard>
  );
}
