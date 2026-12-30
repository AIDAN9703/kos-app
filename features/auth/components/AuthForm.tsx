"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  DefaultValues,
  FieldValues,
  Path,
  SubmitHandler,
  useForm,
  UseFormReturn,
} from "react-hook-form";
import { ZodType } from "zod";
import { useState, useSyncExternalStore } from "react";

import { Button } from "@/shared/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/shared/components/ui/form";
import { Input } from "@/shared/components/ui/input";
import { PasswordInput } from "@/shared/components/ui/password-input";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import Image from "next/image";
import { continueWithGoogle } from "@/features/auth/client/email-auth";
import { withCallback } from "@/features/auth/client/safe-redirect";
import { authClient, useSession } from "@/shared/lib/auth/auth-client";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { EmailOffersLine } from "@/features/marketing/components/public/EmailOffersLine";
import { authInputClass, authMenuButtonClass, authPrimaryButtonClass } from "./auth-ui";
import { VerifyEmailStep } from "./VerifyEmailStep";

/** Each sign-up and sign-in field's label and input type. */
const FIELD_NAMES = {
  firstName: "First Name",
  lastName: "Last Name",
  email: "Email",
  phoneNumber: "Phone Number",
  password: "Password",
};

const FIELD_TYPES = {
  firstName: "text",
  lastName: "text",
  email: "email",
  phoneNumber: "tel",
  password: "password",
};

interface Props<T extends FieldValues> {
  schema: ZodType<T, T>;
  defaultValues: T;
  onSubmit: (data: T) => Promise<{
    success: boolean;
    error?: string;
    data?: { redirectUrl?: string; message: string };
  }>;
  type: "SIGN_IN" | "SIGN_UP";
  /** The page to come back to once signed in; without one, the ?callbackUrl= in the address. */
  callbackUrl?: string;
  /** Signed in: carry on here instead of moving on to /after-sign-in (the booking page). */
  onSignedIn?: () => void;
  /** Switch between signing in and signing up, in place. With neither, the footer is left out. */
  onSwitchToSignUp?: () => void;
  onSwitchToSignIn?: () => void;
  /** Leave out the Google button, the offers line and the footer (SignInWays shows its own). */
  hideGoogle?: boolean;
}

const noSubscription = () => () => {};

/** Small pill marking the sign-in method this browser used last time. */
function LastUsedPill() {
  return (
    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
      Last used
    </span>
  );
}

/**
 * The password form, inside a card or a page that has its own title: sign in
 * (the sign-in card, an owner invite, List your boat) or sign up (List your
 * boat). A sign-up ends on the code step that confirms the email.
 */
const AuthForm = <T extends FieldValues>({
  type,
  schema,
  defaultValues,
  onSubmit,
  callbackUrl: givenCallbackUrl,
  onSignedIn,
  onSwitchToSignUp,
  onSwitchToSignIn,
  hideGoogle = false,
}: Props<T>) => {
  const searchParams = useSearchParams();
  const isSignIn = type === "SIGN_IN";
  const { isSubmitting, handleAuth, finish } = useAuth<T>();
  const { refetch } = useSession();
  // Signed up (and signed in) with this email, not confirmed yet: offer the code step.
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);

  // The page to come back to; with none, signing in ends in the person's own area.
  const callbackUrl = givenCallbackUrl ?? searchParams.get("callbackUrl") ?? undefined;
  const prefilledEmail = searchParams.get("email") ?? "";
  const prefilledPhone = searchParams.get("phone") ?? "";

  const mergedDefaultValues = {
    ...defaultValues,
    ...(prefilledEmail && { email: prefilledEmail }),
    ...(prefilledPhone && { phoneNumber: prefilledPhone }),
  } as DefaultValues<T>;

  const form: UseFormReturn<T> = useForm({
    resolver: zodResolver(schema),
    defaultValues: mergedDefaultValues,
  });

  // After a password sign-up, the code step that confirms the email, with "Later" to go straight on.
  const askToConfirm = !isSignIn;

  const handleSubmit: SubmitHandler<T> = async (data) => {
    const successMessage = isSignIn
      ? "You have successfully signed in."
      : "You have successfully signed up.";
    const result = await handleAuth(data, onSubmit, callbackUrl, successMessage, {
      stay: askToConfirm || onSignedIn !== undefined,
    });
    if (result.success && onSignedIn && !askToConfirm) {
      await refetch();
      return onSignedIn();
    }
    const email = (data as { email?: unknown }).email;
    if (askToConfirm && result.success) {
      if (typeof email === "string") setConfirmEmail(email.trim().toLowerCase());
      else await finish(callbackUrl, successMessage);
    }
  };

  // From a cookie only the browser can read; null during the server render.
  const lastMethod = useSyncExternalStore(
    noSubscription,
    () => authClient.getLastUsedLoginMethod(),
    () => null
  );

  if (confirmEmail) {
    // Signed in already; the code confirms the email. It moves on itself, so it doesn't refresh
    // this page first.
    return (
      <div className="w-full">
        <VerifyEmailStep
          email={confirmEmail}
          reason="confirm"
          refresh={false}
          onVerified={() => finish(callbackUrl, "Your email is confirmed.")}
          onLater={() => finish(callbackUrl, "Account created.")}
        />
      </div>
    );
  }

  return (
    <div className="w-full">
      {/* Form */}
      <Form {...form}>
        <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
          {Object.keys(defaultValues).map((field) => (
            <FormField
              key={field}
              control={form.control}
              name={field as Path<T>}
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-sm font-semibold text-foreground">
                    {FIELD_NAMES[field.name as keyof typeof FIELD_NAMES]}
                    {field.name === "phoneNumber" ? (
                      <span className="ml-1 font-normal text-muted-foreground">optional</span>
                    ) : null}
                  </FormLabel>
                  <FormControl>
                    {FIELD_TYPES[field.name as keyof typeof FIELD_TYPES] === "password" ? (
                      <PasswordInput
                        required
                        autoComplete={isSignIn ? "current-password" : "new-password"}
                        {...field}
                        className={authInputClass}
                        placeholder="Enter your password"
                      />
                    ) : (
                      <Input
                        required={field.name !== "phoneNumber"}
                        type={FIELD_TYPES[field.name as keyof typeof FIELD_TYPES]}
                        {...field}
                        className={authInputClass}
                        placeholder={`Enter your ${((FIELD_NAMES[field.name as keyof typeof FIELD_NAMES] ?? field.name) || "").toLowerCase()}`}
                      />
                    )}
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          ))}

          {isSignIn && (
            <div className="-mt-1 text-right">
              <Link
                href={withCallback("/forgot-password", callbackUrl)}
                className="text-sm font-medium text-primary hover:underline"
              >
                Forgot password?
              </Link>
            </div>
          )}

          {/* Google, just under the button, makes an account too. */}
          {hideGoogle ? null : <EmailOffersLine line="agree" />}

          <Button
            type="submit"
            disabled={isSubmitting}
            className={`${authPrimaryButtonClass} mt-1`}
          >
            {isSubmitting ? (
              <div className="flex items-center gap-2">
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>{isSignIn ? "Signing in..." : "Creating account..."}</span>
              </div>
            ) : isSignIn ? (
              <span className="flex items-center gap-2">
                Sign in
                {lastMethod === "email" && <LastUsedPill />}
              </span>
            ) : (
              "Create account"
            )}
          </Button>
        </form>
      </Form>

      {/* Divider */}
      {hideGoogle ? null : (
        <div className="my-4 flex items-center gap-3">
          <div className="h-px flex-1 bg-gray-200" />
          <span className="text-xs uppercase tracking-wide text-gray-400">or</span>
          <div className="h-px flex-1 bg-gray-200" />
        </div>
      )}

      {/* Google Sign In */}
      {hideGoogle ? null : (
        <div>
          <button
            type="button"
            onClick={() => continueWithGoogle(callbackUrl)}
            className={`${authMenuButtonClass} gap-2.5`}
          >
            <Image
              src="/icons/google.svg"
              alt="Google"
              width={18}
              height={18}
              className="sm:h-4 sm:w-4"
            />
            <span className="font-medium text-foreground">Continue with Google</span>
            {lastMethod === "google" && <LastUsedPill />}
          </button>
        </div>
      )}

      {/* Footer */}
      {isSignIn && onSwitchToSignUp ? (
        <p className="mt-6 text-center text-sm text-gray-500">
          Don&apos;t have an account?{" "}
          <button
            type="button"
            onClick={onSwitchToSignUp}
            className="font-medium text-primary hover:underline"
          >
            Sign up
          </button>
        </p>
      ) : !isSignIn && onSwitchToSignIn ? (
        <p className="mt-6 text-center text-sm text-gray-500">
          Already have an account?{" "}
          <button
            type="button"
            onClick={onSwitchToSignIn}
            className="font-medium text-primary hover:underline"
          >
            Sign in
          </button>
        </p>
      ) : null}
    </div>
  );
};

export default AuthForm;
