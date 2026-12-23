"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { UNSUBSCRIBE_FAILED } from "@/features/marketing/domain/email-words";
import { unsubscribeAction } from "@/features/marketing/unsubscribe.actions";
import { KOS_CONTACT_EMAIL, KOS_CONTACT_PHONE } from "@/features/messaging/templates/draft";
import { Button } from "@/shared/components/ui/button";
import type { ActionResponse } from "@/shared/lib/types/types";

const inlineLink = "font-medium text-primary underline underline-offset-2";

/** The News switch, for someone who has an account: it asks them to sign in first. */
function NewsSwitchLink({ children }: { children: string }) {
  return (
    <Link href="/profile/settings#notifications" className={inlineLink}>
      {children}
    </Link>
  );
}

/** A link KOS didn't make, or cut short: how to unsubscribe without it. */
export function UnsubscribeOtherWays() {
  return (
    <div className="space-y-4">
      <h1 className="text-heading font-semibold">This unsubscribe link doesn&apos;t work</h1>
      <p className="text-body">
        Part of it may be missing. Try the link in the email again, or write to{" "}
        <a href={`mailto:${KOS_CONTACT_EMAIL}?subject=Unsubscribe`} className={inlineLink}>
          {KOS_CONTACT_EMAIL}
        </a>{" "}
        from the address we email, or call or text {KOS_CONTACT_PHONE}. We&apos;ll take you off.
      </p>
      <p className="text-body">
        Have an account? <NewsSwitchLink>Sign in</NewsSwitchLink> and turn off News and offers in
        your profile.
      </p>
    </div>
  );
}

/** What pressing the button did. */
export function Unsubscribed() {
  return (
    <div role="status" className="space-y-4">
      <h1 className="text-heading font-semibold">You&apos;re unsubscribed</h1>
      <p className="text-body">
        You won&apos;t get offers and news from KOS Yachts by email. We&apos;ll still email you
        about your own trips.
      </p>
      <p className="text-body">
        Changed your mind? <NewsSwitchLink>Sign in</NewsSwitchLink> and turn on News and offers in
        your profile.
      </p>
    </div>
  );
}

type Answer = ActionResponse<boolean> | null;

/**
 * The unsubscribe page's one button. Nothing changes until it's pressed: mail apps and scanners
 * open links by themselves. It says nothing about whose link it is.
 */
export function UnsubscribeForm({ token }: { token: string }) {
  const [answer, send, busy] = useActionState<Answer>(async () => {
    try {
      return await unsubscribeAction(token);
    } catch {
      return { success: false, error: UNSUBSCRIBE_FAILED };
    }
  }, null);

  if (answer?.success) return answer.data ? <Unsubscribed /> : <UnsubscribeOtherWays />;

  return (
    <form action={send} className="space-y-4">
      <h1 className="text-heading font-semibold">Stop offers and news by email?</h1>
      <p className="text-body">
        Press Unsubscribe and KOS Yachts stops sending you offers and news. We&apos;ll still email
        you about your own trips.
      </p>
      {answer ? (
        <p role="alert" className="text-body text-destructive">
          {answer.error}
        </p>
      ) : null}
      <Button type="submit" size="lg" disabled={busy}>
        {busy ? <Loader2 className="animate-spin" aria-label="Unsubscribing" /> : "Unsubscribe"}
      </Button>
    </form>
  );
}
