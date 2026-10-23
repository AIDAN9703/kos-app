import { SignInPanel } from "@/features/auth/components/SignInPanel";

export const metadata = { title: "Sign in | KOS Yachts" };

type Param = string | string[] | undefined;

/** A repeated ?key= arrives as an array: the first one counts. */
function first(value: Param): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Sign in, or sign up: a code by email first (a new email gets an account),
 * then Google, a code by text, or a password. ?callbackUrl= is where the
 * person was going (the proxy sets it), ?email= fills the email, and ?error=
 * is Better Auth's after a failed Google sign-in.
 */
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: Param; email?: Param; error?: Param }>;
}) {
  const query = await searchParams;
  return (
    <SignInPanel
      callbackUrl={first(query.callbackUrl) || "/"}
      defaultEmail={first(query.email) ?? ""}
      googleError={first(query.error)}
    />
  );
}
