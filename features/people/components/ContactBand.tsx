import type { ReactNode } from "react";
import { Mail, Phone } from "lucide-react";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { telHref } from "./people-presentation";

const PILL =
  "inline-flex h-8 max-w-full items-center gap-1.5 rounded-full bg-glass-strong px-3 text-xs font-medium text-foreground ring-1 ring-inset ring-glass-border transition-colors hover:bg-glass-inset";

/** Email and phone as round glass links (write, call), and any facts after them. */
export function ContactBand({
  email,
  phone,
  children,
}: {
  email: string | null;
  phone: string | null;
  children?: ReactNode;
}) {
  const shownPhone = formatPhoneNumberForDisplay(phone) || null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {email ? (
        <a href={`mailto:${email}`} className={PILL}>
          <Mail className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{email}</span>
        </a>
      ) : null}
      {shownPhone && phone ? (
        <a href={telHref(phone)} className={`${PILL} tabular-nums`}>
          <Phone className="size-3.5 shrink-0 text-muted-foreground" />
          {shownPhone}
        </a>
      ) : null}
      {children}
    </div>
  );
}
