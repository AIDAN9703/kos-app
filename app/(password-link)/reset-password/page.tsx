import ResetPasswordForm from "@/features/auth/components/ResetPasswordForm";
import { getResetLink } from "@/features/auth/reset-link.data";
import { getSession } from "@/shared/lib/utils/auth-utils";
import { parseStringParam } from "@/shared/lib/utils/search-params-utils";

export const metadata = { title: "Choose a password" };

type Param = string | string[] | undefined;

/**
 * The set-up and reset link lands here (Better Auth's /reset-password/:token
 * checks it, then sends ?token=, or ?error=INVALID_TOKEN). Whose link it is
 * comes from the server, never the address. Someone else signed in in this
 * browser is told that finishing it signs them in as the link's owner.
 */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: Param; error?: Param }>;
}) {
  const query = await searchParams;
  const token = parseStringParam(query.token);
  const link = token && !parseStringParam(query.error) ? await getResetLink(token) : null;
  if (!token || !link) return <ResetPasswordForm link={null} />;
  const session = await getSession();
  const signedInAs = session && session.user.email !== link.email ? session.user.email : null;
  return <ResetPasswordForm link={{ token, ...link }} signedInAs={signedInAs} />;
}
