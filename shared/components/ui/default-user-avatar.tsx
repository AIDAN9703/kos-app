import Image from "next/image";
import { AvatarFallback } from "@/shared/components/ui/avatar";

interface DefaultUserAvatarFallbackProps {
  size?: "sm" | "md" | "lg";
}

const sizeMap = {
  sm: 24,
  md: 32,
  lg: 48,
};

export function DefaultUserAvatarFallback({
  size = "md",
}: DefaultUserAvatarFallbackProps) {
  const iconSize = sizeMap[size];

  return (
    <AvatarFallback className="bg-muted flex items-center justify-center">
      <Image
        src="/icons/user.svg"
        alt="User"
        width={iconSize}
        height={iconSize}
        className="opacity-60"
      />
    </AvatarFallback>
  );
}
