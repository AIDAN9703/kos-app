"use client";

import { useActionState, useId, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { NEWS_HIDDEN_FIELD, ON_THE_LIST } from "@/features/marketing/domain/email-words";
import { joinNewsAction } from "@/features/marketing/news-signup.actions";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import type { ActionResponse } from "@/shared/lib/types/types";
import { cn } from "@/shared/lib/utils/general-utils";
import { EmailOffersLine } from "./EmailOffersLine";

type Answer = ActionResponse<null> | null;

/** The action, with a dropped connection answered like any other failure. */
async function join(previous: Answer, form: FormData): Promise<Answer> {
  try {
    return await joinNewsAction(previous, form);
  } catch {
    return { success: false, error: "We couldn't add you just now. Please try again." };
  }
}

/**
 * The answer, in the form's place: the same for every address, so it tells
 * nobody who KOS knows. The form can't undo an unsubscribe, since anyone can
 * type an address, so everyone reads how to: the News switch, signed in.
 */
export function NewsJoined({ className }: { className?: string }) {
  return (
    <div role="status" className={cn("space-y-2", className)}>
      <p className="text-lead font-semibold text-primary">{ON_THE_LIST}</p>
      <p className="text-meta text-muted-foreground">
        Unsubscribed before?{" "}
        <Link
          href="/profile/settings#notifications"
          className="font-medium text-primary underline underline-offset-2"
        >
          Sign in
        </Link>{" "}
        and turn on News and offers in your profile.
      </p>
    </div>
  );
}

/** Joining the mailing list from the website (rule 14.2): an email and Join. */
export function NewsSignup({ className }: { className?: string }) {
  const id = useId();
  const [answer, send, busy] = useActionState<Answer, FormData>(join, null);
  // Kept here, so a refused email is still in the box to correct.
  const [email, setEmail] = useState("");

  if (answer?.success) return <NewsJoined className={className} />;

  const error = answer ? (answer.fieldErrors?.email?.[0] ?? answer.error) : null;
  return (
    <form action={send} noValidate className={cn("space-y-3", className)}>
      {/* People never see or reach this field; a bot fills it in and nothing is saved. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor={`${id}-hidden`}>Leave this empty</label>
        <input
          id={`${id}-hidden`}
          name={NEWS_HIDDEN_FIELD}
          type="text"
          tabIndex={-1}
          autoComplete="off"
          defaultValue=""
        />
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <label htmlFor={`${id}-email`} className="sr-only">
          Email address
        </label>
        <Input
          id={`${id}-email`}
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          placeholder="Email address"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-message` : undefined}
          className="h-12 bg-white sm:flex-1"
        />
        <Button type="submit" size="lg" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" aria-label="Joining" /> : "Join"}
        </Button>
      </div>
      {error ? (
        <p id={`${id}-message`} role="alert" className="text-meta text-destructive">
          {error}
        </p>
      ) : null}
      <EmailOffersLine line="join" />
    </form>
  );
}
