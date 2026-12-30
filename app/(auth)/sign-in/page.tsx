import { SignInPanel } from "@/features/auth/components/SignInPanel";
import { parseStringParam } from "@/shared/lib/utils/search-params-utils";

export const metadata = { title: "Sign in" };

type Param = string | string[] | undefined;

/**
 * Sign in, or sign up: a code by email first, then a code by text, Google,
 * or a password. ?callbackUrl= is where the person was going (the proxy sets
 * it; with none, signing in ends in their own area), ?email= fills the email,
 * and ?error= is Better Auth's after a failed Google sign-in. A guest whose
 * account lacks a name or a phone number gives them next (/complete-account).
 */
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: Param; email?: Param; error?: Param }>;
}) {
  const query = await searchParams;
  // A repeated ?key= arrives as an array: the first one counts.
  return (
    <SignInPanel
      callbackUrl={parseStringParam(query.callbackUrl) ?? undefined}
      defaultEmail={parseStringParam(query.email) ?? ""}
      googleError={parseStringParam(query.error)}
    />
  );
}
