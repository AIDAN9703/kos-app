import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/shared/lib/utils/general-utils";

type NoticeTone = "neutral" | "success" | "warning" | "note";

const TONES: Record<NoticeTone, string> = {
  neutral: "bg-muted",
  success: "bg-success-soft",
  warning: "bg-warning-soft ring-1 ring-warning/50 ring-inset",
  note: "bg-muted text-meta",
};

/**
 * A short message on a soft fill, in the flow of the page: "Thanks, your
 * request is in", a checkout return. No icon, and no border but the
 * warning's. className is for layout only.
 *
 * - `warning`: what stops you, or needs a second press: outlined in amber
 *   under an amber title, with the fix in it as a Button variant "warning".
 *   One a page; several problems are rows in it, split by `border-border`.
 * - `note`: an instruction that needs a box, at 14px, in a panel.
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
      data-tone={tone}
      className={cn("rounded-card px-4 py-3 text-body", TONES[tone], className)}
      {...props}
    >
      {title ? (
        <p className={cn("font-semibold", tone === "warning" && "text-warning")}>{title}</p>
      ) : null}
      {children}
    </div>
  );
}

export { Notice, type NoticeTone };
