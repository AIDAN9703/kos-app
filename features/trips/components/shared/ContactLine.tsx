import type { ReactNode } from "react";
import { Mail, Phone } from "lucide-react";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { mailableEmail } from "@/shared/lib/utils/people-display";

/**
 * A record header's contact line (PORTALS 9.3), along the bottom of the
 * trip's, the lead's, a person's and an owner's GlassHero: the email and
 * phone (each copies on click), then on the right who it's assigned to
 * (null on the person and owner pages, which have no assignee).
 */
export function ContactLine({
  email,
  phone,
  assignee,
}: {
  email: string | null;
  /** As it should read and copy. */
  phone: string | null;
  assignee: ReactNode | null;
}) {
  // A stand-in login address (…@kos.placeholder) mails nowhere: it reads as no email.
  const shownEmail = mailableEmail(email);
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-glass-border px-5 py-3 text-sm">
      <span className="flex min-w-0 items-center gap-2">
        <Mail className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        {shownEmail ? (
          <CopyableText value={shownEmail} label="email" className="text-sm text-foreground" />
        ) : (
          <span className="text-muted-foreground">No email</span>
        )}
      </span>
      {phone ? (
        <span className="flex min-w-0 items-center gap-2">
          <Phone className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <CopyableText value={phone} label="phone" className="text-sm text-foreground" />
        </span>
      ) : null}
      {assignee ? <span className="flex min-w-0 sm:ml-auto">{assignee}</span> : null}
    </div>
  );
}
