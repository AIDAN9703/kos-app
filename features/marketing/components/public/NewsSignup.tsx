"use client";

import { useActionState, useId, useState } from "react";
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
 * Joining the mailing list from the website (rule 14.2): an email and Join.
 * The answer is the same for every address, and takes the form's place.
 */
export function NewsSignup({ className }: { className?: string }) {
  const id = useId();
  const [answer, send, busy] = useActionState<Answer, FormData>(join, null);
  // Kept here, so a refused email is still in the box to correct.
  const [email, setEmail] = useState("");

  if (answer?.success) {
    return (
      <p role="status" className={cn("text-lead font-semibold text-primary", className)}>
        {ON_THE_LIST}
      </p>
    );
  }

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
