import { Avatar, AvatarFallback, AvatarImage } from "@/shared/components/ui/avatar";
import { personInitials } from "@/shared/lib/utils/people-display";
import { cn } from "@/shared/lib/utils/general-utils";

const SIZE_CLASSES = {
  40: "size-10 text-sm",
  48: "size-12 text-base",
  56: "size-14 text-lg",
} as const;

interface MonogramProps {
  /** The person's name, for the initials. */
  name: string;
  /** Their photo; while it loads, or without one, the initials show. */
  src?: string | null;
  size?: keyof typeof SIZE_CLASSES;
  className?: string;
}

/** A person: their photo, or white initials on navy. */
export function Monogram({ name, src, size = 40, className }: MonogramProps) {
  return (
    <Avatar className={cn(SIZE_CLASSES[size], className)}>
      {src ? <AvatarImage src={src} alt="" className="object-cover" /> : null}
      <AvatarFallback className="bg-primary font-semibold tracking-wide text-white">
        {personInitials(name)}
      </AvatarFallback>
    </Avatar>
  );
}
