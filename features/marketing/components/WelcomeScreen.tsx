"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { useNow } from "@/features/admin/hooks/useNow";
import { offerForEmail } from "@/features/marketing/domain/campaign-offer";
import { ADDRESS_MISSING } from "@/features/marketing/domain/campaign-rules";
import {
  sameWords,
  WELCOME_AFTER_HOURS,
  WELCOME_BUTTON,
  WELCOME_WORDS,
  welcomeEmailContent,
} from "@/features/marketing/domain/welcome-email";
import { offerButton } from "@/features/marketing/lib/campaign-email";
import type { CampaignOffer, WelcomeEmail } from "@/features/marketing/marketing.types";
import { saveWelcomeEmail, sendWelcomeTest } from "@/features/marketing/welcome.actions";
import { OFFERS_PATH } from "@/features/offers/components/admin/offer-words";
import { FormBar } from "@/shared/admin/components/FormBar";
import {
  GlassColumns,
  GlassFigure,
  GlassHeader,
  GlassPanel,
} from "@/shared/admin/components/glass";
import { KeyValueList, KeyValueRow } from "@/shared/components/blocks/key-value";
import { Notice } from "@/shared/components/blocks/notice";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { plural } from "@/shared/lib/utils/plural";
import { DraftSection, focusStop, stopsAbout, StopsNotice } from "./draft-parts";
import { EmailFields, type SetWords } from "./EmailFields";
import { EmailPreview } from "./EmailPreview";
import { focusField } from "./focus-field";
import { OfferPicker } from "./OfferPicker";
import { teamDay } from "./screen-words";
import {
  contentBlockers,
  inputProblems,
  NEEDS_SUPER_ADMIN,
  refusedInput,
  sectionProblem,
  type SendBlocker,
} from "./send-blockers";
import { SendTestButton } from "@/shared/admin/components/SendTestButton";
import { draftInput } from "./use-campaign-autosave";

const OFFER_ID = "offer";
const UNREACHED = "Couldn't reach the server. Try again.";

/** Who gets it and when: the same for every welcome email, so there's nothing to set. */
const DELIVERY = [
  { label: "Audience", value: "New sign-ups with no booking" },
  { label: "Send time", value: `${plural(WELCOME_AFTER_HOURS, "hour")} after sign-up` },
  { label: "Frequency", value: "Once per customer" },
];

/** One of the welcome email's numbers. */
function Figure({ label, value, line }: { label: string; value: number; line?: ReactNode }) {
  return (
    <GlassFigure
      label={label}
      value={<span className="text-2xl tracking-tight">{value.toLocaleString("en-US")}</span>}
      line={line}
      className="border-glass-border not-first:border-l"
    />
  );
}

/**
 * The welcome email, laid out as a campaign's draft: on or off, what came of it, its offer, its
 * content, and the email as people get it. The switch and the offer save at once. The content
 * saves with Save changes, since the next person who signs up gets what's saved. Without the
 * company's mailing address nothing goes out, so that comes first; an offer whose code doesn't
 * work today leaves the email, and the page says so.
 */
export function WelcomeScreen({
  welcome,
  offers,
  canEditAddress,
  from,
  myEmail,
  myFirstName,
  readAt,
}: {
  welcome: WelcomeEmail & { mailingAddress: string | null };
  /** The ones that can go in an email. */
  offers: CampaignOffer[];
  /** May this person add the mailing address (settings:edit, as the server checks)? */
  canEditAddress: boolean;
  from: string;
  myEmail: string;
  myFirstName: string;
  /** When the page was read. */
  readAt: Date;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const now = useNow(readAt);
  const { onAt, offer, offerProblem, mailingAddress, sent, booked } = welcome;
  const [turning, setTurning] = useState(false);
  /** The offer being saved: it stands in until the page has it. */
  const [picked, setPicked] = useState<{ id: string | null } | null>(null);
  const lastPick = useRef(0);
  const [wrong, setWrong] = useState<{
    with: "switch" | "offer" | "words";
    error: string;
    fieldErrors: Record<string, string[]> | null;
  } | null>(null);
  /** The words as they were last saved, and as they're typed. */
  const [saved, setSaved] = useState(welcome.words);
  const [words, setWords] = useState(welcome.words);
  const [savingWords, setSavingWords] = useState(false);
  const [uploading, setUploading] = useState(false);
  /** Save was pressed with something missing: from then on each field says what it needs. */
  const [asked, setAsked] = useState(false);
  const on = onAt !== null;
  const offerId = picked ? picked.id : (offer?.id ?? null);

  // What people get today: without a code that doesn't work.
  const working = offer && !offerProblem ? offerForEmail(offer, now) : null;
  const changed = !sameWords(words, saved);
  const blanks = contentBlockers({
    subject: words.subject,
    offerId: null,
    ...welcomeEmailContent(words, null),
  });
  const refused = wrong?.with === "words" ? wrong : null;
  const problems = inputProblems(blanks, refused, asked);

  useEffect(() => {
    if (!changed) return;
    // Asks "Leave site?".
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  const set: SetWords = (key, value) => {
    setWords((w) => ({ ...w, [key]: value }));
    if (refused) setWrong(null);
  };

  /**
   * What went wrong, or null. Each is saved apart: this page may be old, and saving them all would
   * put back what someone else changed since.
   */
  async function save(
    change: Parameters<typeof saveWelcomeEmail>[0]
  ): Promise<(Pick<ActionResponse<null>, "fieldErrors"> & { error: string }) | null> {
    setWrong(null);
    const result = await saveWelcomeEmail(change).catch(() => null);
    if (result?.success) return null;
    return { error: result?.error ?? UNREACHED, fieldErrors: result?.fieldErrors };
  }

  /** Nothing blank in the words, or the cursor goes to the first that is. */
  function wordsReady(): boolean {
    const [blank] = blanks;
    if (blank?.kind !== "field" || !blank.field) return true;
    // The errors first, so the field they take the cursor to already says its own.
    flushSync(() => setAsked(true));
    focusField(blank.field);
    return false;
  }

  /** Turned on with changes typed, they go with it: what's on screen is what people get. */
  async function turn() {
    if (!on && mailingAddress === null) return focusStop();
    const withWords = !on && changed;
    if (withWords && !wordsReady()) return;
    setTurning(true);
    const failed = await save({ on: !on, ...(withWords && { words: draftInput(words) }) });
    setTurning(false);
    if (failed) return refuse(withWords && failed.fieldErrors ? "words" : "switch", failed);
    if (withWords) setSaved(words);
    toast({ title: on ? "Welcome email turned off" : "Welcome email turned on" });
  }

  async function saveWords() {
    if (!wordsReady()) return;
    setSavingWords(true);
    const failed = await save({ words: draftInput(words) });
    setSavingWords(false);
    if (failed) return refuse("words", failed);
    setSaved(words);
    setAsked(false);
    toast({ title: "Welcome email saved" });
  }

  function refuse(
    what: "switch" | "words",
    { error, fieldErrors = null }: { error: string; fieldErrors?: Record<string, string[]> | null }
  ) {
    flushSync(() => setWrong({ with: what, error, fieldErrors }));
    const field = what === "words" ? refusedInput({ error, fieldErrors }) : null;
    if (field) focusField(field);
  }

  /** Saved as it's picked; the arrow keys can pass several, so only the last one speaks. */
  async function pick(id: string | null) {
    const mine = ++lastPick.current;
    setPicked({ id });
    const failed = await save({ offerId: id });
    if (mine !== lastPick.current) return;
    if (failed === null) return void toast({ title: "Offer updated" });
    setPicked(null);
    setWrong({ with: "offer", error: failed.error, fieldErrors: null });
  }

  /** A code that starts later isn't wrong: the panel says so, and nothing has to change. */
  const comingUp = offer?.status === "COMING_UP";
  const badOffer = offerProblem && !comingUp ? offerProblem : null;
  const stops: SendBlocker[] =
    mailingAddress === null
      ? [
          {
            kind: "address",
            canFix: canEditAddress,
            message: `${on ? "The welcome email isn't being sent. " : ""}${canEditAddress ? ADDRESS_MISSING : NEEDS_SUPER_ADMIN}`,
          },
        ]
      : badOffer
        ? [
            {
              kind: "field",
              section: "OFFER",
              field: OFFER_ID,
              what: "Offer unavailable",
              missing: false,
              message: `${badOffer}${on ? " Until then, the welcome email is sent without it." : ""}`,
            },
          ]
        : [];
  return (
    <>
      <GlassHeader
        back="/admin/marketing/campaigns"
        title="Welcome email"
        meta={
          <>
            <Badge tone={on ? "success" : "neutral"}>{on ? "On" : "Off"}</Badge>
            {onAt ? <span className="text-[13px]">Since {teamDay(onAt, now)}</span> : null}
          </>
        }
        actions={
          <Button
            type="button"
            size="pill"
            // With changes to save, Save changes is the page's gold button.
            variant={on || changed ? "glass" : "default"}
            disabled={turning || savingWords || uploading}
            onClick={() => void turn()}
          >
            {turning ? "Saving…" : on ? "Turn off" : "Turn on"}
          </Button>
        }
      />
      <GlassColumns
        split="7/5"
        sticky
        sideLabel="Email preview"
        side={
          <EmailPreview
            from={from}
            subject={words.subject}
            content={welcomeEmailContent(words, working)}
            mailingAddress={mailingAddress}
            firstName={myFirstName}
            overBar={changed}
            actions={
              <SendTestButton
                myEmail={myEmail}
                savedFirst={wordsReady}
                send={(to) => sendWelcomeTest(to, draftInput(words))}
              />
            }
          />
        }
      >
        <StopsNotice stops={stops} pending={0} onFix={() => focusField(OFFER_ID)} />
        {wrong?.with === "switch" ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {wrong.error}
          </p>
        ) : null}

        {on || sent > 0 ? (
          <GlassPanel flush>
            <dl className="grid grid-cols-2">
              <Figure label="Emails sent" value={sent} />
              {offer && booked !== null ? (
                <Figure label="Bookings" value={booked} line={`With ${offer.code}`} />
              ) : null}
            </dl>
          </GlassPanel>
        ) : null}

        <GlassPanel title="Audience and schedule">
          <KeyValueList className="*:text-sm [&_dt]:shrink-0 [&_dt]:text-muted-foreground">
            {DELIVERY.map(({ label, value }) => (
              <KeyValueRow key={label} label={label} value={value} />
            ))}
          </KeyValueList>
        </GlassPanel>

        <DraftSection title="Offer" problem={badOffer ? "Offer unavailable" : null}>
          <OfferPicker
            id={OFFER_ID}
            offers={offers}
            current={offer}
            value={offerId}
            onChange={(id) => void pick(id)}
            onCreate={() => router.push(`${OFFERS_PATH}/new`)}
            now={now}
            error={wrong?.with === "offer" ? wrong.error : null}
            stoppedBy={stopsAbout(stops, OFFER_ID)}
          />
          {offerProblem && comingUp ? <Notice tone="note">{offerProblem}</Notice> : null}
        </DraftSection>

        {/* The margin keeps whatever is gone to, or tabbed to, clear of the bar at the bottom. */}
        <div className="[&_:is(input,textarea,button,label)]:scroll-mb-48">
          <DraftSection
            title="Content"
            problem={asked ? sectionProblem(blanks, "CONTENT") : null}
            action={
              sameWords(words, WELCOME_WORDS) ? null : (
                <Button
                  type="button"
                  variant="glass"
                  size="pill-sm"
                  onClick={() => setWords(WELCOME_WORDS)}
                >
                  Restore default
                </Button>
              )
            }
          >
            <EmailFields
              fields={words}
              button={working ? offerButton(working.code) : WELCOME_BUTTON}
              set={set}
              errorOf={(id) => problems[id] ?? null}
              onUploading={setUploading}
            />
          </DraftSection>
        </div>
      </GlassColumns>

      {changed ? (
        <FormBar
          status={
            <>
              <p role="status">{uploading ? "Uploading image…" : "Unsaved changes"}</p>
              {refused ? (
                <p role="alert" className="font-semibold text-destructive">
                  {refused.error}
                </p>
              ) : null}
            </>
          }
        >
          <Button
            type="button"
            variant="glass"
            size="pill"
            disabled={savingWords || uploading}
            onClick={() => {
              setWords(saved);
              setAsked(false);
              setWrong(null);
            }}
          >
            Discard
          </Button>
          <Button
            type="button"
            size="pill"
            disabled={savingWords || turning || uploading}
            onClick={() => void saveWords()}
          >
            {savingWords ? "Saving…" : "Save changes"}
          </Button>
        </FormBar>
      ) : null}
    </>
  );
}
