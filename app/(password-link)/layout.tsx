import type { ReactNode } from "react";

import { AuthFrame } from "@/features/auth/components/AuthFrame";

/**
 * The set-up and reset link's page, in the sign-in frame but outside the
 * (auth) group, which sends a signed-in visitor on: a new staff member who
 * signed in by code first can still open their link and choose a password.
 * Finishing it signs this browser in as the link's owner.
 */
export default function PasswordLinkLayout({ children }: { children: ReactNode }) {
  return <AuthFrame>{children}</AuthFrame>;
}
