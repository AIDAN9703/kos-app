"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { useNow } from "@/features/admin/hooks/useNow";
import { CANT_GO_IN_EMAIL, offerForEmail } from "@/features/marketing/domain/campaign-offer";
import { fieldsOf } from "@/features/marketing/domain/campaign-review";
import { campaignText, textProblem } from "@/features/marketing/domain/campaign-text";
import { reachable } from "@/features/marketing/domain/campaign-rules";
import {
  campaignLabel,
  CAMPAIGN_NAME_MAX,
  failedSendWords,
  mayHaveGoneOut,
  SEND_UNKNOWN,
} from "@/features/marketing/domain/campaign-words";
import { offerButton } from "@/features/marketing/lib/campaign-email";
import {
  planCampaign,
  sendCampaign,
  sendCampaignTest,
} from "@/features/marketing/marketing.actions";
import type {
  Campaign,
  CampaignAudience,
  CampaignOffer,
  SocialPost,
} from "@/features/marketing/marketing.types";
import { OFFERS_PATH } from "@/features/offers/components/admin/offer-words";
import { GlassColumns, GlassHeader } from "@/shared/admin/components/glass";
import { Notice } from "@/shared/components/blocks/notice";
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
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { COPY_WITHOUT_LAST_CHANGES, sentMeanwhile, unsavedWords } from "./autosave";
import { CampaignPosts } from "./CampaignPosts";
import { CampaignSendDialog, type SendRefusal } from "./CampaignSendDialog";
import { CampaignStatusBadge } from "./campaign-status";
import { goesAt, likelyAt, type CampaignWhen } from "./campaign-when";
import {
  DraftBar,
  DraftSection,
  focusStop,
  stopsAbout,
  StopsNotice,
  UnsyncedNotice,
} from "./draft-parts";
import { DraftMenu } from "./DraftMenu";
import { DuplicateCampaignButton, type BeforeCopy } from "./DuplicateCampaignButton";
import { EmailFields, type FieldError } from "./EmailFields";
import { EmailPreview } from "./EmailPreview";
import { focusField } from "./focus-field";
import { OfferPicker } from "./OfferPicker";
import {
  inputProblems,
  nextBlocker,
  pageStops,
  progressWords,
  refusedInput,
  sectionProblem,
  sendBlockers,
  type SendBlocker,
} from "./send-blockers";
import { SendTestButton } from "@/shared/admin/components/SendTestButton";
import { SmsPanel } from "./SmsPanel";
import { draftInput, useCampaignAutosave } from "./use-campaign-autosave";
import { WhenFields } from "./WhenFields";

const PREVIEW_ID = "email-preview";
/** In the empty button fields of a campaign with no offer: it goes out without a button. */
const BUTTON_EXAMPLE = {
  label: "Book your trip",
  url: "https://www.kosyachts.com/boats/search",
};
const UNREACHED = "Couldn't reach the server. Try again.";

/** "All subscribers (4,812)" */
const audienceWords = (a: CampaignAudience) => `${a.label} (${a.size.toLocaleString("en-US")})`;

/**
 * A draft: a panel each for its details (name, audience and offer), its email, its text and its
 * schedule, every one saying what's wrong with it, then its social posts, which it can go out without. The
 * email is beside them as people will see it. The bar at the bottom always says whether it's saved
 * and what's missing, and holds the one gold button, Review and send: while something is missing
 * it goes there, and every field left says what it needs. What the amber block says is said only
 * there, with its field outlined.
 * It saves itself a moment after each change, when the tab is hidden and when the page closes,
 * and tries again until the server has it (use-campaign-autosave). A test, a copy and a send each
 * save the latest words first.
 */
export function DraftCampaign({
  campaign,
  audiences,
  offers,
  madeOfferId,
  posts,
  pending,
  pendingRemovals,
  mailingAddress,
  canEditAddress,
  from,
  testAddressesOnly,
  smsConnected,
  ideaSms,
  myEmail,
  myFirstName,
  readAt,
}: {
  campaign: Campaign;
  audiences: CampaignAudience[];
  /** The ones that can go in an email. */
  offers: CampaignOffer[];
  /** The offer just made for it with Create offer: it's picked as the page opens. */
  madeOfferId: string | null;
  /** The social posts that are part of it, by day. */
  posts: SocialPost[];
  pending: number;
  pendingRemovals: number;
  mailingAddress: string | null;
  /** May this person add the mailing address (settings:edit, as the server checks)? */
  canEditAddress: boolean;
  from: string;
  /** Off the live site: only test addresses (…@resend.dev) get campaigns, and only they count. */
  testAddressesOnly: boolean;
  /** Text messages can go out. */
  smsConnected: boolean;
  /** The text of the idea it was made from (Idea Studio), for Add SMS. */
  ideaSms: string | null;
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
  const [uploading, setUploading] = useState(false);
  /** Review and send was pressed with something missing: from then on each field says what it needs. */
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    if (madeOfferId === null) return;
    // Once: a refresh, or a saved link, picks nothing.
    window.history.replaceState(null, "", window.location.pathname);
    const made = offers.find((o) => o.id === madeOfferId);
    if (!made) {
      return void toast({
        title: "Offer not added",
        description: CANT_GO_IN_EMAIL,
      });
    }
    set("offerId", made.id);
    toast({ title: `${made.code} added` });
  }, [madeOfferId, offers, set, toast]);

  const audience = audiences.find((a) => a.value === fields.audience) ?? audiences[0];
  const size = audience?.size ?? 0;
  const ready = audience?.ready ?? 0;
  /** People of the audience Resend doesn't have yet. */
  const missing = size - ready;
  const recipients = reachable({ all: size, ready }, when.later ? likelyAt(when, now) : null, now);
  const known = campaign.offer ? [...offers, campaign.offer] : offers;
  const offer = known.find((o) => o.id === fields.offerId) ?? null;
  const refused =
    save.phase === "refused" && save.error
      ? { error: save.error, fieldErrors: save.fieldErrors }
      : null;
  const blockers = sendBlockers({
    fields,
    offer,
    when,
    now,
    mailingAddress,
    canEditAddress,
    pendingRemovals,
    recipients: size,
    textRecipients: audience?.texts ?? 0,
    smsConnected,
    unsynced: size > 0 && recipients === 0,
    elsewhere: audiences.some((a) => a.value !== audience?.value && a.size > 0),
    testAddressesOnly,
    refused,
  });
  const next = nextBlocker(blockers);
  const emailOffer = offer && offerForEmail(offer, now);
  const label = campaignLabel(fields);
  const named = fields.name.trim() || fields.subject.trim();

  const stops = pageStops(blockers);
  const problems = inputProblems(blockers, refused, asked);
  const errorOf: FieldError = (id) => problems[id] ?? null;
  const nameStop = stopsAbout(stops, "campaign-name");
  const audienceStop = stopsAbout(stops, "audience");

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
    unsaved("Campaign not duplicated");
    return { go: false };
  };

  /** Opens a page this draft needs, and stays while a change was refused: leaving would lose it. */
  async function leaveFor(href: string) {
    if (await savedFirst("Changes not saved")) router.push(href);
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

  /** Where its sentence is, in view: its row of the amber block, or its field. */
  function goTo(blocker: SendBlocker) {
    const row = stops.indexOf(blocker);
    if (row !== -1) focusStop(row);
    else if (blocker.kind === "field" && blocker.field) focusField(blocker.field);
  }

  /** A fix's button: does it, or goes to the field it's done in. */
  function fix(blocker: SendBlocker) {
    if (blocker.kind === "gone") {
      // Nothing typed here can be saved any more: show what went out.
      discard();
      router.refresh();
    } else if (blocker.kind === "field") {
      if (blocker.href) void leaveFor(blocker.href);
      else if (blocker.field) focusField(blocker.field);
      else window.location.reload();
    }
  }

  function review() {
    if (next === null) return setReviewing(true);
    // The errors first, so the field they take the cursor to already says its own.
    flushSync(() => setAsked(true));
    goTo(next);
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

  return (
    <>
      <GlassHeader
        back="/admin/marketing/campaigns"
        title={
          // No name yet: the placeholder, muted, so it doesn't read as one.
          <span className={cn(!named && "text-muted-foreground")}>{label}</span>
        }
        meta={<CampaignStatusBadge status="DRAFT" failed={campaign.failedSend !== null} />}
        actions={
          <>
            <Button asChild variant="glass" size="pill" className="xl:hidden">
              <a href={`#${PREVIEW_ID}`}>Preview</a>
            </Button>
            <DuplicateCampaignButton campaignId={campaign.id} beforeCopy={beforeCopy} />
            <DraftMenu campaignId={campaign.id} label={label} onDeleted={discard} />
          </>
        }
      />

      <GlassColumns
        split="7/5"
        sticky
        sideLabel="Email preview"
        side={
          <EmailPreview
            id={PREVIEW_ID}
            from={from}
            subject={fields.subject}
            content={{ ...fields, offer: emailOffer }}
            mailingAddress={mailingAddress}
            firstName={myFirstName}
            overBar
            actions={
              <SendTestButton
                myEmail={myEmail}
                savedFirst={() => savedFirst("Test email not sent")}
                send={(to) => sendCampaignTest(campaign.id, to)}
              />
            }
          />
        }
      >
        {/* One amber block at a time: what stops it now comes first. */}
        {campaign.failedSend && stops.length === 0 ? (
          <Notice tone="warning" title="Campaign not sent" className="text-sm">
            {failedSendWords(campaign.failedSend)}
          </Notice>
        ) : null}
        <StopsNotice stops={stops} pending={pending} onFix={fix} />
        {/* The margin keeps whatever is gone to, or tabbed to, clear of the bar at the bottom. */}
        <div className="flex flex-col gap-5 [&_:is(input,textarea,button,label)]:scroll-mb-48">
          <DraftSection
            title="Details"
            problem={sectionProblem(blockers, "AUDIENCE") ?? sectionProblem(blockers, "OFFER")}
          >
            {/* By the panel's own width: beside the preview it can be narrower than on a tablet. */}
            <div className="@container">
              <div className="grid items-start gap-4 @md:grid-cols-2 @2xl:grid-cols-3">
                <Field
                  label="Campaign name"
                  htmlFor="campaign-name"
                  hint="Internal only."
                  error={errorOf("campaign-name")}
                  className="@md:col-span-2 @2xl:col-span-1"
                >
                  <Input
                    id="campaign-name"
                    value={fields.name}
                    maxLength={CAMPAIGN_NAME_MAX}
                    autoComplete="off"
                    aria-invalid={errorOf("campaign-name") !== null || nameStop !== undefined}
                    aria-describedby={nameStop ?? "campaign-name-message"}
                    onChange={(e) => set("name", e.target.value)}
                    // Left empty, the campaign goes by its subject line.
                    placeholder={fields.subject.trim() || "June open dates"}
                  />
                </Field>
                <Field
                  label="Audience"
                  htmlFor="audience"
                  hint={
                    testAddressesOnly
                      ? "Test site: only …@resend.dev contacts."
                      : "Unsubscribed contacts are excluded."
                  }
                  error={errorOf("audience")}
                >
                  <Select value={fields.audience} onValueChange={(v) => v && set("audience", v)}>
                    <SelectTrigger
                      id="audience"
                      aria-invalid={errorOf("audience") !== null || audienceStop !== undefined}
                      aria-describedby={audienceStop ?? "audience-message"}
                    >
                      {/* The words as children: Radix fills SelectValue only after hydration. */}
                      <SelectValue>{audience ? audienceWords(audience) : null}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {audiences.map((a) => (
                        <SelectItem key={a.value} value={a.value}>
                          {audienceWords(a)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <OfferPicker
                  id="offer"
                  offers={offers}
                  current={campaign.offer}
                  value={fields.offerId}
                  onChange={(offerId) => set("offerId", offerId)}
                  onCreate={() => void leaveFor(`${OFFERS_PATH}/new?campaign=${campaign.id}`)}
                  now={now}
                  error={errorOf("offer")}
                  stoppedBy={stopsAbout(stops, "offer")}
                />
              </div>
            </div>
            {/* With people to take off, the amber block's button syncs these too. */}
            {pendingRemovals === 0 && !(recipients === 0 && size > 0) ? (
              <UnsyncedNotice pending={pending} missing={missing} scheduled={when.later} />
            ) : null}
          </DraftSection>

          <DraftSection title="Email" problem={sectionProblem(blockers, "CONTENT")}>
            <EmailFields
              fields={fields}
              button={offer ? offerButton(offer.code) : BUTTON_EXAMPLE}
              set={set}
              errorOf={errorOf}
              onUploading={setUploading}
            />
          </DraftSection>

          <SmsPanel
            campaignId={campaign.id}
            value={fields.textBody}
            suggested={ideaSms}
            onChange={(textBody) => set("textBody", textBody)}
            offer={emailOffer}
            recipients={audience?.texts ?? 0}
            audience={audience?.label ?? "All subscribers"}
            connected={smsConnected}
            problem={sectionProblem(blockers, "SMS")}
            error={
              // What it says is wrong as it's typed; the offer's end date is the amber block's.
              fields.textBody.trim()
                ? (textProblem(fields.textBody, emailOffer) ?? errorOf("sms-message"))
                : null
            }
            savedFirst={() => savedFirst("Test SMS not sent")}
          />

          <DraftSection title="Schedule" problem={sectionProblem(blockers, "SCHEDULE")}>
            <WhenFields
              when={when}
              onChange={(changed) => void changeWhen(changed)}
              now={now}
              dayError={dayError}
              errorOf={errorOf}
            />
          </DraftSection>

          <CampaignPosts
            posts={posts}
            campaign={{ id: campaign.id, label }}
            day={when.later ? when.day : null}
            now={now}
          />
        </div>
      </GlassColumns>

      <DraftBar
        save={save}
        progress={progressWords(blockers)}
        uploading={uploading}
        onReview={review}
      />

      <CampaignSendDialog
        open={reviewing}
        onOpenChange={setReviewing}
        audience={audience?.label ?? "All subscribers"}
        recipients={recipients}
        subject={fields.subject}
        offer={offer}
        sms={
          fields.textBody.trim()
            ? { text: campaignText(fields.textBody, emailOffer), recipients: audience?.texts ?? 0 }
            : null
        }
        goesAt={goesAt(when)}
        now={now}
        blockers={blockers}
        pending={pending}
        missing={missing}
        onFix={fix}
        onSend={send}
      />
    </>
  );
}
