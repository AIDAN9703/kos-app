import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/shared/lib/utils/general-utils";

type NoticeTone = "neutral" | "success";

const TONES: Record<NoticeTone, string> = {
  neutral: "bg-muted",
  success: "bg-success-soft",
};

/**
 * A short message on a soft fill, in the flow of the page: "Thanks, your
 * request is in", a checkout return. No border, no icon. className is for
 * layout only.
 */
function Notice({
  tone = "neutral",
  title,
  children,
  className,
  ...props
}: Omit<ComponentProps<"div">, "title"> & {
  tone?: NoticeTone;
  /** The first line, semibold. */
  title?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      data-slot="notice"
      className={cn("rounded-card px-4 py-3 text-body", TONES[tone], className)}
      {...props}
    >
      {title ? <p className="font-semibold">{title}</p> : null}
      {children}
    </div>
  );
}

export { Notice, type NoticeTone };
