"use client";

import { useState, useTransition } from "react";
import { Switch } from "@/shared/components/ui/switch";
import { OFFER_TEXTS_SWITCH, textTerms } from "@/features/marketing/domain/text-words";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ContactPreferencesInput } from "@/features/profile/profile.data";
import type { ContactPreferences } from "@/features/profile/profile.types";
import { updateContactPreferences } from "@/features/profile/account.actions";

/**
 * How the person hears from KOS: texts about their trips, which they agree to
 * (rule 14.1), offers and news by email, which are on until they turn them
 * off (14.2; for someone who works with KOS, off until they turn them on; see
 * ContactPreferences.newsRow for who has no switch), and offers by text, a yes
 * of their own (14.9), for the number it names.
 * Each is saved on their customer record on change; the switch goes back if
 * the server says no. Trip emails (the link to pay, receipts, trip details)
 * always go: they're the trip.
 */
export function NotificationPreferencesForm({ initial }: { initial: ContactPreferences }) {
  const { toast } = useToast();
  const [prefs, setPrefs] = useState(initial);
  const [, startTransition] = useTransition();

  const save = (change: ContactPreferencesInput) => {
    const previous = prefs;
    setPrefs((p) => ({ ...p, ...change }));
    startTransition(async () => {
      const result = await updateContactPreferences(change);
      if (!result.success) {
        setPrefs(previous);
        toast({ title: "Couldn't save", description: result.error, variant: "destructive" });
      }
    });
  };

  // The page's, not the state's: a number added above shows here at once.
  const { offerTextsPhone } = initial;
  const needsEmail = prefs.newsRow === "CONFIRM_EMAIL";
  const offerTextsLine = needsEmail
    ? "Confirm your email first."
    : prefs.textsStopped
      ? "Off, because you replied STOP."
      : offerTextsPhone === null
        ? "Add a mobile number to your profile."
        : textTerms(offerTextsPhone);

  return (
    <div className="divide-y divide-border border-b border-border">
      <div className="flex items-center justify-between gap-4 py-4">
        <div>
          <p className="text-body">Trip emails</p>
          <p className="mt-0.5 text-meta text-muted-foreground">
            Your link to pay, receipts, trip details and reminders. Always on: they&apos;re your
            trip.
          </p>
        </div>
        <span className="shrink-0 text-meta text-muted-foreground">Always on</span>
      </div>
      <div className="flex items-center justify-between gap-4 py-4">
        <div>
          <label htmlFor="sms-consent" className="text-body">
            Texts about your trips
          </label>
          <p className="mt-0.5 text-meta text-muted-foreground">
            {prefs.textsStopped
              ? "You replied STOP, so texts are off. Reply START to any of our texts to turn them back on."
              : "Reminders and day-of updates from the KOS Yachts team. Reply STOP to any text to opt out."}
          </p>
        </div>
        <Switch
          id="sms-consent"
          checked={prefs.texts}
          disabled={prefs.textsStopped}
          onCheckedChange={(checked) => save({ texts: checked })}
        />
      </div>
      {prefs.newsRow === "NONE" ? null : (
        <div className="flex items-center justify-between gap-4 py-4">
          <div>
            <label htmlFor="marketing-consent" className="text-body">
              News and offers
            </label>
            <p className="mt-0.5 text-meta text-muted-foreground">
              {prefs.newsRow === "CONFIRM_EMAIL"
                ? "Confirm your email first. Then you can turn offers and news on or off here."
                : "Offers and news from KOS Yachts by email. Turn them on or off here; every one also has an unsubscribe link."}
            </p>
          </div>
          <Switch
            id="marketing-consent"
            checked={prefs.marketing}
            disabled={prefs.newsRow === "CONFIRM_EMAIL"}
            onCheckedChange={(checked) => save({ marketing: checked })}
          />
        </div>
      )}
      {prefs.newsRow === "NONE" ? null : (
        <div className="flex items-center justify-between gap-4 py-4">
          <div>
            <label htmlFor="offer-texts-consent" className="text-body">
              {OFFER_TEXTS_SWITCH}
            </label>
            <p className="mt-0.5 text-meta text-muted-foreground">{offerTextsLine}</p>
          </div>
          <Switch
            id="offer-texts-consent"
            checked={prefs.offerTexts}
            disabled={offerTextsPhone === null || prefs.textsStopped || needsEmail}
            onCheckedChange={(checked) => save({ offerTexts: checked })}
          />
        </div>
      )}
    </div>
  );
}
