"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import AuthForm from "@/features/auth/components/AuthForm";
import { signUpWithEmail } from "@/features/auth/client/email-auth";
import { signUpSchema } from "@/features/_validation/validations";

/**
 * Create an account with a password. The quicker way is a code by email on
 * the sign-in page, which makes the account too, with the email already
 * verified (a password sign-up verifies it from the link it sends).
 */
const Page = () => {
  const callbackUrl = useSearchParams().get("callbackUrl");
  const codeHref = `/sign-in${callbackUrl ? `?callbackUrl=${encodeURIComponent(callbackUrl)}` : ""}`;
  return (
    <div className="space-y-4">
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
      <p className="rounded-xl bg-white/90 px-4 py-3 text-center text-sm text-slate-600 shadow-sm">
        Rather not pick a password?{" "}
        <Link href={codeHref} className="font-semibold text-primary hover:underline">
          Get a code by email
        </Link>
      </p>
    </div>
  );
};

export default Page;
