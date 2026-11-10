import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  type AvatarSize,
} from "@/shared/components/ui/avatar";
import { personInitials } from "@/shared/lib/utils/people-display";

interface MonogramProps {
  /** The person's name, for the initials. */
  name: string;
  /** Their photo; while it loads, or without one, the initials show. */
  src?: string | null;
  size?: AvatarSize;
  /** Layout only. */
  className?: string;
}

/** A person: their photo, or their initials on the grey fill (Avatar). */
export function Monogram({ name, src, size = "md", className }: MonogramProps) {
  return (
    <Avatar size={size} className={className}>
      {src ? <AvatarImage src={src} alt="" /> : null}
      <AvatarFallback>{personInitials(name)}</AvatarFallback>
    </Avatar>
  );
}
