import Image from "next/image";
import { personInitials } from "@/shared/lib/utils/people-display";

/**
 * The 28px mark beside the other side's messages in a thread: the KOS
 * Yachts crest on the primary for the team (as the guest reads it), the
 * guest's initials on the muted fill for the team. Decorative: the name
 * above the group says who wrote it.
 */
export function ChatAvatar({ team, name }: { team: boolean; name: string }) {
  return team ? (
    <span
      aria-hidden
      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary"
    >
      <Image
        src="/icons/transparent-white-newer-logo.png"
        alt=""
        width={18}
        height={18}
        className="size-[18px]"
      />
    </span>
  ) : (
    <span
      aria-hidden
      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground"
    >
      {personInitials(name)}
    </span>
  );
}
