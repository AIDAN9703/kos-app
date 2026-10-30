import { Mail, Phone } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { mailableEmail } from "@/shared/lib/utils/people-display";
import { telHref } from "./people-presentation";

/**
 * Write or call them, from a record's header (the person page, the owner
 * face): glass pills that open the mail app or the phone. The address and
 * number themselves are on the record's Details rows, where they're edited,
 * so the header doesn't repeat them.
 */
export function ContactButtons({ email, phone }: { email: string | null; phone: string | null }) {
  const shownPhone = formatPhoneNumberForDisplay(phone) || null;
  // A stand-in login address (…@kos.placeholder) mails nowhere: no Email for it.
  const mailTo = mailableEmail(email);
  if (!mailTo && !(phone && shownPhone)) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {mailTo ? (
        <Button asChild variant="glass" size="pill" className="h-11">
          <a href={`mailto:${mailTo}`} title={mailTo}>
            <Mail className="text-muted-foreground" />
            Email
          </a>
        </Button>
      ) : null}
      {phone && shownPhone ? (
        <Button asChild variant="glass" size="pill" className="h-11">
          <a href={telHref(phone)} title={shownPhone}>
            <Phone className="text-muted-foreground" />
            Call
          </a>
        </Button>
      ) : null}
    </div>
  );
}
