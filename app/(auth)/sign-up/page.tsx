"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import AuthForm from "@/features/auth/components/AuthForm";
import { signUpWithEmail } from "@/features/auth/client/email-auth";
import { withCallback } from "@/features/auth/client/safe-redirect";
import { signUpSchema } from "@/features/auth/auth.validation";
import { MyOfferLine } from "@/features/offers/components/public/MyOfferLine";
import { useSession } from "@/shared/lib/auth/auth-client";

/**
 * Create an account with a password. The quicker way is a code by email on
 * the sign-in page, which makes the account too, with the email already
 * verified. A password sign-up is signed in at once and then asked for a code
 * to confirm the email (AuthForm's code step, with "Later"); no link is sent.
 */
const Page = () => {
  const callbackUrl = useSearchParams().get("callbackUrl");
  const codeHref = withCallback("/sign-in", callbackUrl);
  // Signed up (the code step is showing): the "get a code instead" hint no longer applies,
  // and its link would leave the step (this layout sends signed-in visitors on).
  const signedIn = Boolean(useSession().data);
  return (
    <div className="space-y-4">
      <MyOfferLine look="card" />
      <AuthForm
        type="SIGN_UP"
        schema={signUpSchema}
        defaultValues={{
          email: "",
          firstName: "",
          lastName: "",
          phoneNumber: "",
          password: "",
        }}
        onSubmit={signUpWithEmail}
      />
      {signedIn ? null : (
        <p className="rounded-xl bg-white/90 px-4 py-3 text-center text-sm text-slate-600 shadow-sm">
          Rather not pick a password?{" "}
          <Link href={codeHref} className="font-semibold text-primary hover:underline">
            Get a code by email
          </Link>
        </p>
      )}
    </div>
  );
};

export default Page;
