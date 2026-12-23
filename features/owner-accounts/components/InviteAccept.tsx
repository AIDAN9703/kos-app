"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import AuthForm from "@/features/auth/components/AuthForm";
import {
  authInputClass,
  authMenuButtonClass,
  authPrimaryButtonClass,
} from "@/features/auth/components/auth-ui";
import { OtpInput } from "@/features/auth/components/OtpInput";
import { PhoneCodeSignIn } from "@/features/auth/components/PhoneCodeSignIn";
import { continueWithGoogle, signInWithEmail } from "@/features/auth/client/email-auth";
import { afterSignInHref } from "@/features/auth/client/safe-redirect";
import { signInSchema } from "@/features/auth/auth.validation";
import { EmailOffersLine } from "@/features/marketing/components/public/EmailOffersLine";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { PasswordInput } from "@/shared/components/ui/password-input";
import { authClient } from "@/shared/lib/auth/auth-client";
import {
  acceptOwnerInviteAction,
  sendInviteCodeAction,
  signInWithInviteCodeAction,
  signUpFromInviteAction,
} from "../owner-accounts.actions";

/**
 * Where every way in from an invite comes back to: the invite page, which
 * joins straight away once the person is signed in with the invited email
 * (InviteJoin `auto`).
 */
const inviteJoinHref = (token: string) => `/owner-invite/${token}?join=1`;

type Method = "code" | "create" | "password" | "phone";

const OTHER_METHODS: { value: Method; label: string }[] = [
  { value: "code", label: "Code by email" },
  { value: "create", label: "Create a password" },
  { value: "password", label: "Sign in with a password" },
  { value: "phone", label: "Code by text" },
];

/**
 * Signed out: every way in, each finishing at /after-sign-in with the invite
 * as the page to come back to (Batch 4's landing rule). A code by email (the
 * default) and a new password use the invited email, which stays on the
 * server; the page shows it partly hidden. Google, a code by text and a
 * password sign-in use whatever login the person has: joining then needs its
 * email to be the invited one.
 */
export function InviteSignIn({ token, maskedEmail }: { token: string; maskedEmail: string }) {
  const router = useRouter();
  const [method, setMethod] = useState<Method>("code");
  const back = inviteJoinHref(token);
  const done = () => {
    router.push(afterSignInHref(back));
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-5">
      {method === "code" ? (
        <InviteCode token={token} maskedEmail={maskedEmail} onDone={done} />
      ) : method === "create" ? (
        <InviteCreateAccount token={token} maskedEmail={maskedEmail} onDone={done} />
      ) : method === "phone" ? (
        <PhoneCodeSignIn onSuccess={done} />
      ) : (
        <AuthForm
          key="invite-sign-in"
          type="SIGN_IN"
          schema={signInSchema}
          defaultValues={{ email: "", password: "" }}
          onSubmit={signInWithEmail}
          embeddedCallbackUrl={back}
          variant="embedded"
          hideHeading
          hideGoogle
        />
      )}
      {/* Every way in here can make an account, so the line stands once, by all of them. */}
      <EmailOffersLine line="agree" />

      <div className="flex items-center gap-3">
        <div className="h-px flex-1 bg-border" />
        <span className="text-xs uppercase tracking-wide text-muted-foreground">or</span>
        <div className="h-px flex-1 bg-border" />
      </div>

      <div className="flex flex-col gap-2.5">
        <button
          type="button"
          onClick={() => continueWithGoogle(back)}
          className={`${authMenuButtonClass} gap-2.5`}
        >
          <Image src="/icons/google.svg" alt="" width={18} height={18} className="shrink-0" />
          Continue with Google
        </button>
        {OTHER_METHODS.filter((m) => m.value !== method).map((m) => (
          <button
            key={m.value}
            type="button"
            className={authMenuButtonClass}
            onClick={() => setMethod(m.value)}
          >
            {m.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A code emailed to the invited email; a new email gets its account on the spot. */
function InviteCode({
  token,
  maskedEmail,
  onDone,
}: {
  token: string;
  maskedEmail: string;
  onDone: () => void;
}) {
  const [sent, setSent] = useState(false);
  const [resent, setResent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (again = false) => {
    setBusy(true);
    setError(null);
    const result = await sendInviteCodeAction(token);
    setBusy(false);
    if (!result.success) {
      setError(result.error ?? "We couldn't send a code.");
      return;
    }
    setCode("");
    setResent(again);
    setSent(true);
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    const result = await signInWithInviteCodeAction(token, code);
    if (!result.success) {
      setBusy(false);
      setError(result.error ?? "We couldn't sign you in.");
      return;
    }
    // Stays busy while /after-sign-in brings them back to join.
    onDone();
  };

  if (!sent) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm leading-relaxed text-muted-foreground">
          We&apos;ll email a code to{" "}
          <span className="font-semibold text-foreground">{maskedEmail}</span>. No password needed.
        </p>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <Button
          type="button"
          className={authPrimaryButtonClass}
          disabled={busy}
          onClick={() => void send()}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : "Email me a code"}
        </Button>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length === 6) void verify();
      }}
    >
      <p className="text-sm leading-relaxed text-muted-foreground">
        {resent ? "We sent a new code to " : "We sent a code to "}
        <span className="font-semibold text-foreground">{maskedEmail}</span>. It works for 10
        minutes.
      </p>
      <div className="flex flex-col gap-2">
        <Label className="text-sm font-semibold text-foreground">Code</Label>
        <OtpInput value={code} onChange={setCode} disabled={busy} />
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" className={authPrimaryButtonClass} disabled={busy || code.length < 6}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : "Continue"}
      </Button>
      <button
        type="button"
        disabled={busy}
        onClick={() => void send(true)}
        className="self-end text-sm font-medium text-primary transition-colors hover:underline disabled:opacity-50"
      >
        Send a new code
      </button>
    </form>
  );
}

const EMPTY_ACCOUNT = { firstName: "", lastName: "", phoneNumber: "", password: "" };

/** A new account with the invited email and a password (phone optional). */
function InviteCreateAccount({
  token,
  maskedEmail,
  onDone,
}: {
  token: string;
  maskedEmail: string;
  onDone: () => void;
}) {
  const [values, setValues] = useState(EMPTY_ACCOUNT);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof EMPTY_ACCOUNT) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));

  const create = async () => {
    setBusy(true);
    setError(null);
    setErrors({});
    const result = await signUpFromInviteAction(token, values);
    if (!result.success) {
      setBusy(false);
      setErrors(result.fieldErrors ?? {});
      if (!result.fieldErrors) setError(result.error ?? "Couldn't create your account.");
      return;
    }
    onDone();
  };

  const field = (
    key: keyof typeof EMPTY_ACCOUNT,
    label: string,
    input: React.ReactNode,
    optional = false
  ) => (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`invite-${key}`} className="text-sm font-semibold text-foreground">
        {label}
        {optional ? <span className="ml-1 font-normal text-muted-foreground">optional</span> : null}
      </Label>
      {input}
      {errors[key]?.[0] ? <p className="text-sm text-destructive">{errors[key]?.[0]}</p> : null}
    </div>
  );

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <p className="text-sm leading-relaxed text-muted-foreground">
        Your account&apos;s email is{" "}
        <span className="font-semibold text-foreground">{maskedEmail}</span>.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {field(
          "firstName",
          "First name",
          <Input
            id="invite-firstName"
            autoComplete="given-name"
            value={values.firstName}
            onChange={set("firstName")}
            className={authInputClass}
          />
        )}
        {field(
          "lastName",
          "Last name",
          <Input
            id="invite-lastName"
            autoComplete="family-name"
            value={values.lastName}
            onChange={set("lastName")}
            className={authInputClass}
          />
        )}
      </div>
      {field(
        "phoneNumber",
        "Phone",
        <Input
          id="invite-phoneNumber"
          type="tel"
          autoComplete="tel"
          value={values.phoneNumber}
          onChange={set("phoneNumber")}
          className={authInputClass}
        />,
        true
      )}
      {field(
        "password",
        "Password",
        <PasswordInput
          id="invite-password"
          autoComplete="new-password"
          value={values.password}
          onChange={set("password")}
          className={authInputClass}
        />
      )}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" className={authPrimaryButtonClass} disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : "Create account"}
      </Button>
    </form>
  );
}

/**
 * Signed in with the invited email: join, then open the owner portal. With
 * `auto` (back from signing in) it joins straight away, and the button is
 * there again only if that fails.
 */
export function InviteJoin({
  token,
  accountName,
  auto = false,
}: {
  token: string;
  accountName: string;
  auto?: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const started = useRef(false);

  const join = () =>
    startTransition(async () => {
      setError(null);
      const result = await acceptOwnerInviteAction(token);
      if (!result.success) {
        setError(result.error ?? "Couldn't accept the invite.");
        return;
      }
      router.push("/owner");
      router.refresh();
    });

  useEffect(() => {
    if (!auto || started.current) return;
    started.current = true;
    join();
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  if (auto && !error) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Joining {accountName}…
      </p>
    );
  }

  return (
    <div className="grid gap-3">
      <Button size="pill" className="w-full" disabled={pending} onClick={join}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : null}
        Join {accountName}
      </Button>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}

/** Signed in as someone else: who, and a way to sign out and stay on the invite. */
export function InviteWrongPerson({ signedInAs }: { signedInAs: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-muted-foreground">
        You&apos;re signed in as <span className="font-semibold text-foreground">{signedInAs}</span>
        . To join, sign in with the invited email.
      </p>
      <Button
        size="pill"
        variant="glass"
        className="w-full"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await authClient.signOut();
          router.refresh();
          setBusy(false);
        }}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : null}
        Not you? Sign out
      </Button>
    </div>
  );
}
