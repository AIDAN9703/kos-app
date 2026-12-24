"use client";

import { useState } from "react";
import { MessageSquare } from "lucide-react";
import type { CampaignEmailOffer } from "@/features/marketing/lib/campaign-email";
import {
  campaignText,
  TEXT_BODY_MAX,
  TEXTS_NOT_SET_UP,
} from "@/features/marketing/domain/campaign-text";
import { sendCampaignTextTest } from "@/features/marketing/marketing.actions";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import { Textarea } from "@/shared/components/ui/textarea";
import { smsLength } from "@/shared/domain/sms";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { plural } from "@/shared/lib/utils/plural";
import { DraftSection } from "./draft-parts";
import { focusField } from "./focus-field";
import { SmsBubble } from "./SmsBubble";

const MESSAGE_ID = "sms-message";

/** "142 characters, 1 message" */
function lengthWords(text: string): string {
  const { characters, messages } = smsLength(text);
  return `${plural(characters, "character")}, ${plural(messages, "message")}`;
}

/**
 * The text that can go with a draft's email: Add SMS opens its panel, with the message and the
 * text as phones will show it, name, offer, link and STOP line included. It goes only to people
 * who signed up for SMS, and how many that is says so before it's sent.
 */
export function SmsPanel({
  campaignId,
  value,
  suggested,
  onChange,
  offer,
  recipients,
  audience,
  connected,
  problem,
  error,
  savedFirst,
}: {
  campaignId: string;
  value: string;
  /** What Add SMS starts with: the text of the idea this campaign was made from. */
  suggested: string | null;
  onChange: (value: string) => void;
  offer: CampaignEmailOffer | null;
  /** How many phones it reaches. */
  recipients: number;
  /** The audience's name. */
  audience: string;
  connected: boolean;
  /** What's wrong with it, at the panel's title. */
  problem: string | null;
  /** The same, in a sentence under the field. */
  error: string | null;
  savedFirst: () => Promise<boolean>;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(value.trim() !== "");
  const [sending, setSending] = useState(false);

  if (!open) {
    return (
      <DraftSection
        title="SMS"
        problem={null}
        action={
          connected ? (
            <Button
              type="button"
              variant="glass"
              size="pill-sm"
              onClick={() => {
                setOpen(true);
                if (suggested) onChange(suggested);
                // Once the field is there.
                requestAnimationFrame(() => focusField(MESSAGE_ID));
              }}
            >
              <MessageSquare aria-hidden />
              Add SMS
            </Button>
          ) : null
        }
      >
        <p className="text-sm text-muted-foreground">
          {connected ? "Send a text message with this campaign." : TEXTS_NOT_SET_UP}
        </p>
      </DraftSection>
    );
  }

  async function test() {
    setSending(true);
    if (await savedFirst()) {
      const result = await sendCampaignTextTest(campaignId).catch(() => null);
      toast(
        result?.success
          ? { title: result.message ?? "Test SMS sent" }
          : {
              title: "Test SMS not sent",
              description: result?.error ?? "Couldn't reach the server. Try again.",
              variant: "destructive",
            }
      );
    }
    setSending(false);
  }

  const text = campaignText(value, offer);
  return (
    <DraftSection
      title="SMS"
      problem={problem}
      action={
        <Button
          type="button"
          variant="glass"
          size="pill-sm"
          disabled={sending || !value.trim()}
          onClick={() => void test()}
        >
          {sending ? "Sending…" : "Send test SMS"}
        </Button>
      }
    >
      <div className="@container">
        <div className="grid items-start gap-5 @lg:grid-cols-2">
          <Field
            label="Message"
            htmlFor={MESSAGE_ID}
            hint={value.trim() ? lengthWords(text) : "Up to 2 messages of 160 characters."}
            error={error}
          >
            <Textarea
              id={MESSAGE_ID}
              rows={5}
              value={value}
              maxLength={TEXT_BODY_MAX}
              aria-invalid={error !== null}
              aria-describedby={`${MESSAGE_ID}-message`}
              onChange={(e) => onChange(e.target.value)}
            />
          </Field>
          <SmsBubble text={text} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[13px] text-pretty text-muted-foreground">
          {recipients === 0
            ? `No SMS subscribers in ${audience}. Only the email will be sent.`
            : `${plural(recipients, "SMS subscriber")} in ${audience}. Sent between 12 PM and 8 PM ET.`}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="pill-sm"
          onClick={() => {
            onChange("");
            setOpen(false);
          }}
        >
          Remove SMS
        </Button>
      </div>
    </DraftSection>
  );
}
