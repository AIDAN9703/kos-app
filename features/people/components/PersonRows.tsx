import type { ReactNode } from "react";
import Link from "next/link";
import { Badge } from "@/shared/components/ui/badge";

/** Where you change your own sign-in email: Account settings, with a code from each inbox. */
const OWN_EMAIL_HREF = "/profile/settings#personal";

/**
 * A read-only row in the person page's row style (EditableField's look, with
 * no Edit). `action` sits where EditableField puts its pencil: the Access
 * row's, which opens its own editor.
 */
export function ReadOnlyRow({
  label,
  children,
  action,
}: {
  label: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-4 last:border-b-0">
      <div className="min-w-0">
        <p className="text-[13px] text-muted-foreground">{label}</p>
        <div className="mt-0.5 text-[15px] text-foreground">{children}</div>
      </div>
      {action}
    </div>
  );
}

/** "Verified" or "Not verified", beside an email or phone. */
export function VerifiedChip({ verified }: { verified: boolean }) {
  return (
    <Badge tone={verified ? "success" : "warning"}>{verified ? "Verified" : "Not verified"}</Badge>
  );
}

/** A read-only email or phone with its Verified chip, the way the editable row shows it. */
export function VerifiedValue({ value, verified }: { value: ReactNode; verified: boolean }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      {value}
      <VerifiedChip verified={verified} />
    </span>
  );
}

/**
 * Under your own sign-in email on your Directory page, which isn't edited
 * there (the door refuses it): Account settings changes it, confirmed with
 * a code, as anyone's own email is.
 */
export function OwnEmailNote() {
  return (
    <p className="mt-1 text-xs leading-5 text-muted-foreground">
      Change your own email in{" "}
      <Link
        href={OWN_EMAIL_HREF}
        className="font-medium text-foreground underline-offset-4 hover:underline"
      >
        Account settings
      </Link>
      , with a code.
    </p>
  );
}
