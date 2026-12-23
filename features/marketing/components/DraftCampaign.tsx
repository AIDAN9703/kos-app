"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useNow } from "@/features/admin/hooks/useNow";
import { CANT_GO_IN_EMAIL, offerForEmail } from "@/features/marketing/domain/campaign-offer";
import { fieldsOf } from "@/features/marketing/domain/campaign-review";
import {
  campaignLabel,
  CAMPAIGN_NAME_MAX,
  mayHaveGoneOut,
  SEND_UNKNOWN,
} from "@/features/marketing/domain/campaign-words";
import { planCampaign, sendCampaign } from "@/features/marketing/marketing.actions";
import type {
  Campaign,
  CampaignAudience,
  CampaignFields,
  CampaignOffer,
} from "@/features/marketing/marketing.types";
import { OFFERS_PATH } from "@/features/offers/components/admin/offer-words";
import { GlassColumns, GlassHeader, GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { teamToday } from "@/shared/domain/local-time";
import { localDayWords } from "@/shared/domain/when-words";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { COPY_WITHOUT_LAST_CHANGES, sentMeanwhile, unsavedWords } from "./autosave";
import { CampaignSendDialog, type SendRefusal } from "./CampaignSendDialog";
import { CampaignStatusBadge } from "./campaign-status";
import { goesAt, type CampaignWhen } from "./campaign-when";
import { DraftBar, Step, STOPS_ID, StopsNotice } from "./draft-parts";
import { DraftMenu } from "./DraftMenu";
import { DuplicateCampaignButton, type BeforeCopy } from "./DuplicateCampaignButton";
import { EmailFields } from "./EmailFields";
import { EmailPreview } from "./EmailPreview";
import { focusField } from "./focus-field";
import { OfferPicker } from "./OfferPicker";
import { people, teamTime } from "./screen-words";
import {
  CAMPAIGN_STEPS,
  NEEDS_SUPER_ADMIN,
  nextBlocker,
  nextWords,
  pageStops,
  refusedInput,
  sendBlockers,
  stepProblem,
  type CampaignStep,
  type SendBlocker,
} from "./send-blockers";
import { SendTestButton } from "./SendTestButton";
import { draftInput, useCampaignAutosave } from "./use-campaign-autosave";
import { WhenFields } from "./WhenFields";

const PREVIEW_ID = "the-email";
const UNREACHED = "Couldn't reach the server. Try again.";

/** "Right after you review it", "Sat, Dec 26, 10:00 AM ET", or the day alone until it has a time. */
function whenWords(when: CampaignWhen, now: Date): string {
  if (!when.later) return "Right after you review it";
  const at = goesAt(when);
  if (at) return teamTime(at, now);
  return when.day ? localDayWords(when.day, now) : "Pick a day.";
}

/**
 * A draft: who gets it, its offer, the email and when it goes, as four numbered steps, with the
 * email beside them as people will see it. The bar at the bottom always says whether it's saved,
 * and its one gold button names the next thing to do and goes there, until it's Review and send.
 * It saves itself a moment after each change, when the tab is hidden and when the page closes,
 * and tries again until the server has it (use-campaign-autosave). A test, a copy and a send each
 * save the latest words first.
 */
export function DraftCampaign({
  campaign,
  audiences,
  offers,
  madeOfferId,
  pending,
  pendingRemovals,
  mailingAddress,
  canEditAddress,
  from,
  testAddressesOnly,
  myEmail,
  myFirstName,
  readAt,
}: {
  campaign: Campaign;
  audiences: CampaignAudience[];
  /** The ones that can go in an email. */
  offers: CampaignOffer[];
  /** The offer just made for it with Make a new offer: it's picked as the page opens. */
  madeOfferId: string | null;
  pending: number;
  pendingRemovals: number;
  mailingAddress: string | null;
  /** May this person add the mailing address (settings:edit, as the server checks)? */
  canEditAddress: boolean;
  from: string;
  /** Off the live site: only test addresses (…@resend.dev) get campaigns, and only they count. */
  testAddressesOnly: boolean;
  myEmail: string;
  myFirstName: string;
  /** When the page was read. */
  readAt: Date;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const now = useNow(readAt);
  const {
    fields,
    set,
    state: save,
    flush,
    discard,
    current: currentSave,
  } = useCampaignAutosave(campaign.id, () => fieldsOf(campaign));
  const [when, setWhen] = useState<CampaignWhen>({
    later: campaign.plannedFor !== null,
    day: campaign.plannedFor,
    minutes: null,
  });
  const [dayError, setDayError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);

  useEffect(() => {
    if (madeOfferId === null) return;
    // Once: a refresh, or a saved link, picks nothing.
    window.history.replaceState(null, "", window.location.pathname);
    const made = offers.find((o) => o.id === madeOfferId);
    if (!made) {
      return void toast({
        title: "Your new offer isn't in this email",
        description: CANT_GO_IN_EMAIL,
      });
    }
    set("offerId", made.id);
    toast({ title: `${made.code} is in the email` });
  }, [madeOfferId, offers, set, toast]);

  const audience = audiences.find((a) => a.value === fields.audience) ?? audiences[0];
  const recipients = audience?.size ?? 0;
  const known = campaign.offer ? [...offers, campaign.offer] : offers;
  const offer = known.find((o) => o.id === fields.offerId) ?? null;
  const blockers = sendBlockers({
    fields,
    offer,
    when,
    now,
    mailingAddress,
    canEditAddress,
    pendingRemovals,
    recipients,
    elsewhere: audiences.some((a) => a.value !== audience?.value && a.size > 0),
    testAddressesOnly,
    refused:
      save.phase === "refused" && save.error
        ? { error: save.error, fieldErrors: save.fieldErrors }
        : null,
  });
  const next = nextBlocker(blockers);
  const emailOffer = offer && offerForEmail(offer, now);
  const label = campaignLabel(fields);
  const named = fields.name.trim() || fields.subject.trim();

  /** What the server said about this field when it refused the last save. */
  const errorOf = (key: keyof CampaignFields) =>
    save.phase === "refused" ? (save.fieldErrors?.[key]?.[0] ?? null) : null;

  /**
   * Saves the latest words before a test, a copy or another page. When that doesn't land, a toast titled `title`
   * says why (unsavedWords), with the cursor taken to a refused field.
   */
  async function savedFirst(title: string): Promise<boolean> {
    if (await flush()) return true;
    unsaved(title);
    return false;
  }

  function unsaved(title: string) {
    const state = currentSave();
    toast({ title, description: unsavedWords(state), variant: "destructive" });
    if (state.phase !== "refused") return;
    const field = refusedInput({ error: state.error ?? "", fieldErrors: state.fieldErrors });
    if (field) focusField(field);
  }

  /**
   * A copy's save first. A campaign sent or scheduled meanwhile can still be copied: as it was
   * saved, which the copy's toast says. Once copied, nothing more is tried here, so leaving
   * brings no "wasn't saved" toast over the copy's.
   */
  const beforeCopy: BeforeCopy = async () => {
    if (await flush()) return { go: true };
    if (sentMeanwhile(currentSave())) {
      return { go: true, note: COPY_WITHOUT_LAST_CHANGES, afterCopy: discard };
    }
    unsaved("Not copied");
    return { go: false };
  };

  /** Opens a page this draft needs, and stays while a change was refused: leaving would lose it. */
  async function leaveFor(href: string) {
    if (await savedFirst("Not saved yet")) router.push(href);
  }

  /** The day is kept as the draft's planned day, on the calendar. The time isn't, until it's scheduled. */
  async function changeWhen(changed: CampaignWhen) {
    setWhen(changed);
    const day = changed.later ? changed.day : null;
    if (day === (when.later ? when.day : null)) return;
    setDayError(null);
    if (day !== null && day < teamToday(now)) return;
    const result = await planCampaign({ campaignId: campaign.id, day }).catch(() => null);
    if (!result?.success) setDayError(result?.error ?? UNREACHED);
  }

  /** Takes them to what's next, or does it. */
  function fix(blocker: SendBlocker) {
    if (blocker.kind === "gone") {
      // Nothing typed here can be saved any more: show what went out.
      discard();
      router.refresh();
    } else if (blocker.kind !== "field") {
      const stops = document.getElementById(STOPS_ID);
      stops?.scrollIntoView({ block: "center" });
      stops?.querySelector("button")?.focus({ preventScroll: true });
    } else if (blocker.href) {
      void leaveFor(blocker.href);
    } else if (blocker.field) {
      focusField(blocker.field);
    } else {
      window.location.reload();
    }
  }

  /**
   * Send or schedule it, the latest words saved first. What's on screen goes with it: the server
   * refuses if that isn't what's saved. What went wrong, or null.
   */
  async function send(): Promise<SendRefusal | null> {
    if (!(await flush())) return { words: unsavedWords(currentSave()), mayHaveGone: false };
    const at = goesAt(when);
    const result = await sendCampaign(campaign.id, at && at.toISOString(), {
      fields: draftInput(fields),
      offer: emailOffer,
    }).catch(() => null);
    if (!result?.success) {
      const words = result?.error ?? SEND_UNKNOWN;
      const mayHaveGone = mayHaveGoneOut(words);
      // This page then shows what became of it.
      if (mayHaveGone) router.refresh();
      return { words, mayHaveGone };
    }
    toast({ title: result.message ?? "Sent" });
    router.refresh();
    return null;
  }

  const says: Record<CampaignStep, string> = {
    WHO: people(recipients),
    OFFER: offer?.code ?? "No offer",
    EMAIL: "Written",
    WHEN: whenWords(when, now),
  };
  const step = (key: CampaignStep) => {
    const problem = stepProblem(blockers, key);
    return {
      n: CAMPAIGN_STEPS.indexOf(key) + 1,
      done: problem === null,
      says: problem ?? says[key],
    };
  };

  return (
    <>
      <GlassHeader
        back="/admin/marketing/campaigns"
        title={
          // No name yet: the placeholder, muted, so it doesn't read as one.
          <span className={cn(!named && "text-muted-foreground")}>{label}</span>
        }
        meta={<CampaignStatusBadge status="DRAFT" />}
        actions={
          <>
            <Button asChild variant="glass" size="pill" className="xl:hidden">
              <a href={`#${PREVIEW_ID}`}>See the email</a>
            </Button>
            <DuplicateCampaignButton campaignId={campaign.id} beforeCopy={beforeCopy} />
            <DraftMenu campaignId={campaign.id} label={label} onDeleted={discard} />
          </>
        }
      />

      <GlassColumns
        split="7/5"
        sticky
        sideLabel="The email"
        side={
          <EmailPreview
            id={PREVIEW_ID}
            from={from}
            subject={fields.subject}
            content={{ ...fields, offer: emailOffer }}
            mailingAddress={mailingAddress}
            firstName={myFirstName}
            actions={
              <SendTestButton
                campaignId={campaign.id}
                myEmail={myEmail}
                savedFirst={() => savedFirst("Test not sent")}
              />
            }
          />
        }
      >
        <StopsNotice stops={pageStops(blockers)} pending={pending} onFix={fix} />
        <GlassPanel>
          {/* The margin keeps whatever is gone to, or tabbed to, clear of the bar at the bottom. */}
          <div className="flex flex-col gap-6 [&_:is(input,textarea,button,label)]:scroll-mb-48">
            <Step title="Who gets it" {...step("WHO")}>
              <Field
                label="Send it to"
                htmlFor="audience"
                hint={
                  testAddressesOnly
                    ? "This isn't the live site: only test addresses (…@resend.dev) get campaigns, so only they're counted."
                    : "Anyone who unsubscribed is left out for you."
                }
                error={errorOf("audience")}
              >
                <Select value={fields.audience} onValueChange={(v) => v && set("audience", v)}>
                  <SelectTrigger
                    id="audience"
                    aria-invalid={errorOf("audience") !== null}
                    aria-describedby="audience-message"
                  >
                    {/* The words as children: Radix fills SelectValue only after hydration. */}
                    <SelectValue>
                      {audience ? `${audience.label}, ${people(audience.size)}` : null}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {audiences.map((a) => (
                      <SelectItem key={a.value} value={a.value}>
                        {a.label}, {people(a.size)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </Step>

            <Step title="Offer" {...step("OFFER")}>
              <OfferPicker
                id="offer"
                offers={offers}
                current={campaign.offer}
                value={fields.offerId}
                onChange={(offerId) => set("offerId", offerId)}
                onMakeNew={() => void leaveFor(`${OFFERS_PATH}/new?campaign=${campaign.id}`)}
                now={now}
                error={errorOf("offerId")}
              />
            </Step>

            <Step title="The email" {...step("EMAIL")}>
              <EmailFields
                fields={fields}
                offerCode={offer?.code ?? null}
                set={set}
                errorOf={errorOf}
              />
            </Step>

            <Step title="When it goes" {...step("WHEN")}>
              <WhenFields
                when={when}
                onChange={(changed) => void changeWhen(changed)}
                now={now}
                dayError={dayError}
              />
            </Step>

            <div className="border-t border-border pt-6">
              <Field
                label="A name for the team"
                htmlFor="campaign-name"
                optional
                hint="Guests never see it. Left empty, the subject is used."
                error={errorOf("name")}
              >
                <Input
                  id="campaign-name"
                  value={fields.name}
                  maxLength={CAMPAIGN_NAME_MAX}
                  autoComplete="off"
                  aria-invalid={errorOf("name") !== null}
                  aria-describedby="campaign-name-message"
                  onChange={(e) => set("name", e.target.value)}
                  placeholder="June open dates"
                />
              </Field>
            </div>
          </div>
        </GlassPanel>
      </GlassColumns>

      <DraftBar
        stepsDone={CAMPAIGN_STEPS.filter((s) => stepProblem(blockers, s) === null).length}
        save={save}
        next={nextWords(next)}
        waiting={NEEDS_SUPER_ADMIN}
        onNext={() => (next ? fix(next) : setReviewing(true))}
      />

      <CampaignSendDialog
        open={reviewing}
        onOpenChange={setReviewing}
        audience={audience?.label ?? "Everyone"}
        recipients={recipients}
        subject={fields.subject}
        offer={offer}
        goesAt={goesAt(when)}
        from={from}
        now={now}
        blockers={blockers}
        newContacts={pending - pendingRemovals}
        pending={pending}
        onFix={() => next && fix(next)}
        onSend={send}
      />
    </>
  );
}
