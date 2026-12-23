"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { GlassColumns, GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { DatePicker } from "@/shared/components/ui/date-picker";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { Switch } from "@/shared/components/ui/switch";
import type { OfferOpenTo } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { Bps } from "@/shared/money/types";
import { cleanOfferCode, offerSiteWords } from "../../domain/offer-rules";
import { changeOffer, createOffer } from "../../offers.actions";
import { DealQuestion } from "./DealQuestion";
import { BigChoices, DEAL_ID, IDS, messageId, Pair, Question } from "./form-parts";
import { GuestsPicker } from "./GuestsPicker";
import { LockedTerms } from "./LockedTerms";
import {
  draftExample,
  draftTicket,
  fieldsOf,
  firstWrong,
  missingSteps,
  offerErrors,
  refusedFields,
  sameDeal,
  suggestedLastDay,
  type OfferDraft,
  type OfferField,
  type OfferFieldErrors,
  type TicketOffer,
} from "./offer-form-state";
import { OfferTicket } from "./OfferTicket";
import { OFFERS_PATH } from "./offer-words";

const WHO: { value: OfferOpenTo; label: string; line: string }[] = [
  { value: "ANYONE", label: "Anyone", line: "Once each" },
  { value: "FIRST_BOOKING", label: "First booking", line: "New to KOS" },
  { value: "PICKED", label: "Guests I pick", line: "Only them" },
];

/** An offer being changed: what it is now, and what has already happened with it. */
export interface EditedOffer {
  id: string;
  /** A trip has it, or people were emailed it: the code, the deal and who it's for are fixed. */
  locked: boolean;
  /** People were emailed it, its last day too. */
  emailed: boolean;
  turnedOff: boolean;
  used: number;
  booked: number;
}

/**
 * Make an offer, and change one: every question in one page, the ticket filling in beside it, and
 * a bar that stays at the bottom with what the deal does to KOS's money and the one button. The
 * button is never greyed out: while something is missing it says what, and goes there. A deal that
 * loses KOS money turns the bar into a solid orange block and takes a second press.
 */
export function OfferForm({
  start,
  edited,
  campaignHref = null,
  serviceFeeBps,
  now,
}: {
  start: OfferDraft;
  /** Left out for a new one. */
  edited?: EditedOffer;
  /** The draft campaign a new one is made for: it goes back there, and into the email. */
  campaignHref?: string | null;
  serviceFeeBps: Bps;
  now: Date;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [draft, setDraft] = useState(start);
  /** The button was pressed: everything wrong shows, not only what they've been through. */
  const [pressed, setPressed] = useState(false);
  const [visited, setVisited] = useState<ReadonlySet<OfferField>>(new Set());
  const [refused, setRefused] = useState<OfferFieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);

  const locked = edited?.locked ?? false;
  const code = cleanOfferCode(draft.code);
  const missing = missingSteps(draft)[0] ?? null;
  const errors = offerErrors(draft);
  const ticket = draftTicket(draft, now, edited);
  const example = locked ? null : draftExample(draft, serviceFeeBps);
  const changed = JSON.stringify(fieldsOf(draft)) !== JSON.stringify(fieldsOf(start));
  const loses = example !== null && example.losesMoney && !(edited && sameDeal(draft, start));

  /** What to say under a field: the server's answer, or our own once they've left it or pressed. */
  function wrong(field: OfferField): string | undefined {
    if (refused[field]) return refused[field];
    const blank = missingSteps(draft).some((step) => step.field === field);
    return pressed || (visited.has(field) && !blank) ? errors[field] : undefined;
  }

  function set(change: Partial<OfferDraft>, ...fields: OfferField[]) {
    setDraft((d) => ({ ...d, ...change }));
    setAsking(false);
    setFailure(null);
    setRefused((r) =>
      Object.fromEntries(Object.entries(r).filter(([f]) => !fields.includes(f as OfferField)))
    );
  }

  const left = (field: OfferField) => () => setVisited((v) => new Set(v).add(field));

  function goTo(field: OfferField) {
    const id = field === "percentBps" && draft.deal !== "PERCENT" ? DEAL_ID : IDS[field];
    const control = document.getElementById(id);
    control?.focus({ preventScroll: true });
    // The tiles' own radio is hidden, so its tile is what comes into view.
    (control?.closest("label") ?? control)?.scrollIntoView({ block: "center" });
  }

  async function press(second = false) {
    setPressed(true);
    setFailure(null);
    const first = missing?.field ?? firstWrong(errors);
    if (first) return goTo(first);
    if (loses && !second) return setAsking(true);

    setSaving(true);
    const fields = fieldsOf(draft);
    const result = await (
      edited ? changeOffer({ offerId: edited.id, fields }) : createOffer(fields)
    ).catch(() => null);
    if (result?.success) {
      const id = edited?.id ?? (result.data as { offerId: string }).offerId;
      if (edited) toast({ title: "Saved" });
      // The button stays busy until the next page is up.
      if (campaignHref) return router.push(`${campaignHref}?offer=${id}`);
      return router.push(`${OFFERS_PATH}/${id}${edited ? "" : "?made=1"}`);
    }
    setSaving(false);
    setAsking(false);
    const under = refusedFields(result?.fieldErrors ?? {});
    setRefused(under);
    const refusedField = firstWrong(under);
    if (refusedField) goTo(refusedField);
    else setFailure(result?.error ?? "Couldn't reach the server. Try again.");
  }

  const done = edited ? "Save changes" : "Make the offer";
  const anyway = edited ? "Save it anyway" : "Make it anyway";
  const gold = saving ? "Saving…" : (missing?.button ?? done);

  const name = (
    <Question
      id={IDS.name}
      title="A name for the team"
      labels
      error={wrong("name")}
      hint="Guests never see it. Leave it empty to use the code."
    >
      <Input
        id={IDS.name}
        value={draft.name}
        placeholder="Holiday 2026"
        onChange={(e) => set({ name: e.target.value }, "name")}
        onBlur={left("name")}
        autoComplete="off"
        aria-invalid={wrong("name") !== undefined}
        aria-describedby={messageId(IDS.name)}
      />
    </Question>
  );

  return (
    <>
      <GlassColumns
        split="7/5"
        sideFirst
        sticky
        sideLabel="The offer so far"
        side={<OfferTicket offer={ticket} now={now} />}
      >
        <GlassPanel>
          {/* The margin keeps whatever is gone to, or tabbed to, clear of the bar at the bottom. */}
          <div className="flex flex-col gap-6 [&_:is(input,button,label)]:scroll-mb-48">
            {locked && edited ? (
              <>
                <LockedTerms offer={ticket} offerId={edited.id} />
                {name}
              </>
            ) : (
              <>
                <DealQuestion draft={draft} set={set} left={left} wrong={wrong} />

                <Pair>
                  <Question
                    id={IDS.code}
                    title="What's the code?"
                    labels
                    error={wrong("code") ?? (/[^A-Z0-9]/.test(code) ? errors.code : undefined)}
                    hint="4 to 20 letters and numbers. Guests type it when they book."
                  >
                    <Input
                      id={IDS.code}
                      value={draft.code}
                      // Shown in capitals; the spaces go as they type.
                      onChange={(e) => set({ code: e.target.value.replace(/\s/g, "") }, "code")}
                      onBlur={left("code")}
                      placeholder="HOLIDAY"
                      className="uppercase"
                      autoCapitalize="characters"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      aria-invalid={wrong("code") !== undefined}
                      aria-describedby={messageId(IDS.code)}
                    />
                  </Question>
                  {name}
                </Pair>

                <Question id={IDS.openTo} title="Who can use it?" error={wrong("openTo")}>
                  <BigChoices
                    id={IDS.openTo}
                    label="Who can use it?"
                    options={WHO}
                    value={draft.openTo}
                    onChange={(openTo) => set({ openTo }, "openTo", "pickedCustomerIds")}
                  />
                </Question>
              </>
            )}

            {draft.openTo === "PICKED" ? (
              <Question
                id={IDS.pickedCustomerIds}
                title="Which guests?"
                error={wrong("pickedCustomerIds")}
              >
                <GuestsPicker
                  id={IDS.pickedCustomerIds}
                  picked={draft.picked}
                  onChange={(picked) => set({ picked }, "pickedCustomerIds")}
                  invalid={wrong("pickedCustomerIds") !== undefined}
                />
              </Question>
            ) : null}

            <Question id={IDS.startsOn} title="When does it work?">
              <div className="grid items-start gap-4 sm:grid-cols-2">
                <Field label="Starts" htmlFor={IDS.startsOn} error={wrong("startsOn")}>
                  <DatePicker
                    id={IDS.startsOn}
                    value={draft.startsOn}
                    onChange={(startsOn) => set({ startsOn }, "startsOn", "bookBy")}
                    invalid={wrong("startsOn") !== undefined}
                    aria-describedby={messageId(IDS.startsOn)}
                  />
                </Field>
                <div className="flex flex-col gap-3">
                  <Field
                    label="Book by"
                    htmlFor={IDS.bookBy}
                    // A last day before the first is plain to see, so it's said at once.
                    error={refused.bookBy ?? errors.bookBy}
                    hint={draft.bookBy ? "The last day to book. They can sail later." : undefined}
                  >
                    <DatePicker
                      id={IDS.bookBy}
                      value={draft.bookBy}
                      placeholder="No last day"
                      onChange={(bookBy) => set({ bookBy }, "bookBy")}
                      invalid={(refused.bookBy ?? errors.bookBy) !== undefined}
                      aria-describedby={messageId(IDS.bookBy)}
                    />
                  </Field>
                  <label className="flex min-h-6 w-fit cursor-pointer items-center gap-2.5 text-meta">
                    <Checkbox
                      checked={draft.bookBy === null}
                      onCheckedChange={(none) =>
                        set({ bookBy: none ? null : suggestedLastDay(draft.startsOn) }, "bookBy")
                      }
                    />
                    No last day
                  </label>
                </div>
              </div>
              {edited?.emailed && draft.bookBy !== start.bookBy ? (
                <Notice tone="warning" role="status">
                  People were already emailed {ticket.code}. Their email keeps the last day it was
                  sent with.
                </Notice>
              ) : null}
            </Question>

            <Pair>
              <Question
                id={IDS.maxUses}
                title="How many times can it be used?"
                error={wrong("maxUses")}
                hint="Each guest can use it once."
              >
                <div className="flex flex-wrap items-center gap-3">
                  <SegmentedPills
                    label="How many times can it be used?"
                    options={[
                      { value: "none", label: "No limit" },
                      { value: "some", label: "Only this many" },
                    ]}
                    value={draft.limit === null ? "none" : "some"}
                    onChange={(pick) =>
                      set({ limit: pick === "none" ? null : (draft.limit ?? "") }, "maxUses")
                    }
                  />
                  {draft.limit !== null ? (
                    <Input
                      id={IDS.maxUses}
                      inputMode="numeric"
                      className="w-28"
                      value={draft.limit}
                      placeholder="50"
                      onChange={(e) => set({ limit: e.target.value }, "maxUses")}
                      onBlur={left("maxUses")}
                      aria-label="How many times"
                      aria-invalid={wrong("maxUses") !== undefined}
                      aria-describedby={messageId(IDS.maxUses)}
                    />
                  ) : null}
                </div>
              </Question>

              <Question
                id={IDS.showOnSite}
                title="Show it on the website"
                labels
                hint={siteHint(ticket, now)}
                aside={
                  <Switch
                    id={IDS.showOnSite}
                    checked={draft.showOnSite}
                    onCheckedChange={(showOnSite) => set({ showOnSite }, "showOnSite")}
                    aria-describedby={messageId(IDS.showOnSite)}
                  />
                }
              />
            </Pair>
          </div>
        </GlassPanel>
      </GlassColumns>

      <BottomBar
        loses={loses}
        asking={asking}
        anyway={anyway}
        line={
          example ? (
            <>
              <span className="font-semibold">{example.sentence}</span>{" "}
              <span className={loses ? undefined : "text-muted-foreground"}>
                At the usual 15% markup, after card fees.
              </span>
            </>
          ) : (
            <span className="text-muted-foreground">
              {!locked
                ? "Pick what they get to see what KOS keeps."
                : changed
                  ? "Trips that already have it keep their price."
                  : "Nothing changed yet."}
            </span>
          )
        }
        failure={failure}
        onChangeIt={() => {
          setAsking(false);
          goTo("percentBps");
        }}
      >
        {loses ? (
          <Button
            type="button"
            variant="ink"
            size="next"
            className="max-sm:w-full"
            disabled={saving}
            onClick={(e) => {
              // The second click of a double click isn't a second thought.
              if (asking && e.detail > 1) return;
              void press(asking);
            }}
          >
            {asking && !saving ? anyway : gold}
          </Button>
        ) : (
          <Button
            type="button"
            size="next"
            className="max-sm:w-full"
            disabled={saving}
            onClick={() => void press()}
          >
            {gold}
          </Button>
        )}
      </BottomBar>
    </>
  );
}

/** What visitors would read, or who knows about it otherwise. */
function siteHint(offer: TicketOffer, now: Date): string {
  if (!offer.showOnSite) return "Off: only people you give the code or the link know about it.";
  const readers = offer.openTo === "PICKED" ? "the guests you pick" : "visitors";
  const ready = offer.code !== "" && (offer.percentBps !== null || offer.amountCents !== null);
  return ready
    ? `On: ${readers} see “${offerSiteWords(offer, now)}”`
    : `On: ${readers} see the code and what it takes off.`;
}

/**
 * The bar at the bottom: what the deal does to KOS's money, what went wrong, and the button. A
 * deal that loses money makes the whole bar the orange block, the one place it's said.
 */
function BottomBar({
  loses,
  asking,
  anyway,
  line,
  failure,
  onChangeIt,
  children,
}: {
  loses: boolean;
  asking: boolean;
  /** The second press's words, which the block asks as a question. */
  anyway: string;
  line: ReactNode;
  failure: string | null;
  onChangeIt: () => void;
  children: ReactNode;
}) {
  const refusal = failure ? (
    <p role="alert" className={loses ? "font-semibold" : "font-semibold text-destructive"}>
      {failure}
    </p>
  ) : null;
  if (loses) {
    return (
      <Notice
        tone="warning"
        title={asking ? `${anyway}? KOS loses money.` : "KOS loses money with this offer."}
        // Heard at once only when it asks: until then it changes with every digit typed.
        role={asking ? "alert" : "status"}
        className="sticky bottom-0 z-30 mt-5"
      >
        <div className="mt-1 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 text-meta">
            <p>{line}</p>
            {refusal}
          </div>
          <div className="flex shrink-0 flex-col items-center gap-x-5 gap-y-1 sm:flex-row-reverse">
            {children}
            {asking ? (
              <Button type="button" variant="link" size="pill" onClick={onChangeIt}>
                Change it
              </Button>
            ) : null}
          </div>
        </div>
      </Notice>
    );
  }
  return (
    <div className="glass-panel sticky bottom-0 z-30 mt-5 flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between sm:pl-5">
      <div aria-live="polite" className="min-w-0 text-meta max-sm:px-2 max-sm:pt-1">
        <p>{line}</p>
        {refusal}
      </div>
      <div className="ml-auto shrink-0 max-sm:w-full">{children}</div>
    </div>
  );
}
