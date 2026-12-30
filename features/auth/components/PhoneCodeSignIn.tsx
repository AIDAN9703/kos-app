"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useSession } from "@/shared/lib/auth/auth-client";

import {
  completePhoneProfile,
  sendPhoneCode,
  verifyPhoneCode,
} from "@/features/auth/phone-sign-in.actions";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { OtpInput } from "./OtpInput";
import { authInputClass, authPrimaryButtonClass } from "./auth-ui";

type Step = "phone" | "code" | "profile";

interface PhoneCodeSignInProps {
  onSuccess: () => void;
}

/**
 * Sign in with a code by text: a known, verified number signs in; a new one
 * gives a name and an email, which the account can't be made without, so it
 * has nothing left to give after (missingDetails). That email isn't proven
 * yet, so booking asks for the emailed code first (VerifyEmailStep).
 */
export function PhoneCodeSignIn({ onSuccess }: PhoneCodeSignInProps) {
  const { refetch } = useSession();
  const { toast } = useToast();
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  // Proof the number was verified, for the profile step (the code is only checked once).
  const [signUpProof, setSignUpProof] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [resent, setResent] = useState(false);

  /** Texts a code; `again` is "Send a new code" (limited per number, like the first). */
  const sendCode = async (again = false) => {
    setIsLoading(true);
    try {
      const result = await sendPhoneCode(phone);
      if (!result.success) {
        toast({
          title: "Could not send code",
          description: result.error,
          variant: "destructive",
        });
        return;
      }
      setCode("");
      setResent(again);
      setStep("code");
      toast({
        title: again ? "New code sent" : "Code sent",
        description: "Check your messages for a 6-digit code.",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyCode = async () => {
    setIsLoading(true);
    try {
      const result = await verifyPhoneCode(phone, code);
      if (!result.success) {
        toast({
          title: "Couldn't sign you in",
          description: result.error,
          variant: "destructive",
        });
        return;
      }

      if (result.data?.existingUser) {
        await refetch();
        toast({ title: "Signed in", description: "Welcome back." });
        onSuccess();
        return;
      }

      setSignUpProof(result.data?.signUpProof ?? "");
      setStep("profile");
    } finally {
      setIsLoading(false);
    }
  };

  const handleCompleteProfile = async () => {
    setIsLoading(true);
    try {
      const result = await completePhoneProfile(signUpProof, {
        firstName,
        lastName,
        email,
      });
      if (!result.success) {
        toast({
          title: "Could not finish",
          description: result.error,
          variant: "destructive",
        });
        return;
      }
      await refetch();
      toast({ title: "You're all set", description: result.message });
      onSuccess();
    } finally {
      setIsLoading(false);
    }
  };

  if (step === "phone") {
    return (
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="phone-sign-in" className="text-sm font-semibold text-foreground">
            Phone number
          </Label>
          <Input
            id="phone-sign-in"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="(555) 555-5555"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className={authInputClass}
          />
        </div>
        <Button
          type="button"
          className={authPrimaryButtonClass}
          disabled={isLoading || !phone.trim()}
          onClick={() => void sendCode()}
        >
          {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Continue"}
        </Button>
      </div>
    );
  }

  if (step === "code") {
    return (
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-muted-foreground">
          {resent ? "Enter the new code we sent to " : "Enter the code we sent to "}
          <span className="font-bold text-foreground">{phone}</span>
        </p>
        <div className="space-y-2">
          <Label className="text-sm font-semibold text-foreground">Verification code</Label>
          <OtpInput value={code} onChange={setCode} disabled={isLoading} />
        </div>
        <Button
          type="button"
          className={authPrimaryButtonClass}
          disabled={isLoading || code.length < 4}
          onClick={handleVerifyCode}
        >
          {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Verify"}
        </Button>
        <div className="flex items-center justify-between text-sm">
          <button
            type="button"
            onClick={() => setStep("phone")}
            className="font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Use a different number
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void sendCode(true)}
            className="font-medium text-primary transition-colors hover:underline disabled:opacity-50"
          >
            Send a new code
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-muted-foreground">
        Almost there — just a few details to finish up.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="phone-first-name" className="text-sm font-semibold text-foreground">
            First name
          </Label>
          <Input
            id="phone-first-name"
            autoComplete="given-name"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            className={authInputClass}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="phone-last-name" className="text-sm font-semibold text-foreground">
            Last name
          </Label>
          <Input
            id="phone-last-name"
            autoComplete="family-name"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            className={authInputClass}
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="phone-email" className="text-sm font-semibold text-foreground">
          Email
        </Label>
        <Input
          id="phone-email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={authInputClass}
        />
      </div>
      <Button
        type="button"
        className={authPrimaryButtonClass}
        disabled={isLoading || !firstName.trim() || !lastName.trim() || !email.trim()}
        onClick={handleCompleteProfile}
      >
        {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Finish"}
      </Button>
    </div>
  );
}
