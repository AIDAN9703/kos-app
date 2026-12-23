"use client";

import { useState } from "react";
import { sendCampaignTest } from "@/features/marketing/marketing.actions";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { useToast } from "@/shared/lib/hooks/use-toast";

const TO_ID = "test-to";

/**
 * "Send a test": the draft as it is now, to one address. `savedFirst` saves the latest words
 * before it goes and, when they don't land, says why itself.
 */
export function SendTestButton({
  campaignId,
  myEmail,
  savedFirst,
}: {
  campaignId: string;
  myEmail: string;
  savedFirst: () => Promise<boolean>;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(myEmail);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!to.trim()) return setError("Type an email address.");
    setSending(true);
    setError(null);
    if (!(await savedFirst())) {
      setSending(false);
      setOpen(false);
      return;
    }
    const result = await sendCampaignTest(campaignId, to).catch(() => null);
    setSending(false);
    if (!result?.success) {
      return setError(result?.error ?? "Couldn't reach the server. Try again.");
    }
    setOpen(false);
    toast({ title: result.message ?? "Test sent" });
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="glass" size="pill-sm">
          Send a test
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
        <form
          className="flex flex-col gap-3"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <Field label="Send a test to" htmlFor={TO_ID} error={error}>
            <Input
              id={TO_ID}
              type="email"
              value={to}
              aria-invalid={error !== null}
              aria-describedby={`${TO_ID}-message`}
              onChange={(e) => {
                setTo(e.target.value);
                setError(null);
              }}
            />
          </Field>
          <Button type="submit" variant="glass" size="pill" className="w-full" disabled={sending}>
            {sending ? "Sending…" : "Send the test"}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
