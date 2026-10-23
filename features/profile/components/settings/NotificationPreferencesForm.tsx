"use client";

import { useState, useTransition } from "react";
import { Label } from "@/shared/components/ui/label";
import { Switch } from "@/shared/components/ui/switch";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ContactPreferencesInput } from "@/features/profile/profile.data";
import type { ContactPreferences } from "@/features/profile/profile.types";
import { updateContactPreferences } from "../../actions/account.actions";

/**
 * How the person hears from KOS: texts about their trips (rule 14.1) and
 * news and offers by email (14.2). Each is consent on their customer record,
 * saved on change; the switch goes back if the server says no. Trip emails
 * (the link to pay, receipts, trip details) always go: they're the trip.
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

  return (
    <div className="divide-y divide-gray-200 border-b border-gray-200">
      <div className="flex items-center justify-between gap-4 py-4">
        <div>
          <p className="text-sm font-medium text-primary">Trip emails</p>
          <p className="mt-0.5 text-xs leading-5 text-slate-500">
            Your link to pay, receipts, trip details and reminders. Always on: they&apos;re your
            trip.
          </p>
        </div>
        <span className="shrink-0 text-xs font-semibold text-slate-500">Always on</span>
      </div>
      <div className="flex items-center justify-between gap-4 py-4">
        <div>
          <Label htmlFor="sms-consent" className="text-sm font-medium text-primary">
            Texts about your trips
          </Label>
          <p className="mt-0.5 text-xs leading-5 text-slate-500">
            {prefs.textsStopped
              ? "You replied STOP, so texts are off. Text START to (305) 521-8877 to turn them back on."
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
      <div className="flex items-center justify-between gap-4 py-4">
        <div>
          <Label htmlFor="marketing-consent" className="text-sm font-medium text-primary">
            News and offers
          </Label>
          <p className="mt-0.5 text-xs leading-5 text-slate-500">
            Occasional emails about new boats, destinations and offers. Every one has an unsubscribe
            link.
          </p>
        </div>
        <Switch
          id="marketing-consent"
          checked={prefs.marketing}
          onCheckedChange={(checked) => save({ marketing: checked })}
        />
      </div>
    </div>
  );
}
