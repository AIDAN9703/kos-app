import { daySchema } from "@/features/marketing/marketing.validation";
import type { StudioPage } from "@/features/marketing/studio.types";
import { IDEA_KINDS, type BriefInput } from "@/features/marketing/studio.validation";
import { teamToday } from "@/shared/domain/local-time";
import { localDayWords } from "@/shared/domain/when-words";

/** The New ideas form's answers. Pure. */
export type BriefForm = Required<BriefInput>;

const NEW_BRIEF: BriefForm = {
  kind: "POST",
  about: "",
  theme: null,
  boatId: null,
  offerId: null,
  keyDate: null,
  channels: ["INSTAGRAM"],
};

/**
 * What the form opens with. ?date= is a day of the calendar: it's named in the brief, with its key
 * date picked if it has one. ?kind=EMAIL and ?offer= come from New campaign. What isn't known, or
 * has passed, is left out.
 */
export function briefFrom(
  query: { date?: string; kind?: string; offer?: string },
  page: Pick<StudioPage, "offers" | "keyDates">,
  now: Date
): BriefForm {
  const date = daySchema.safeParse(query.date);
  const day = date.success && date.data >= teamToday(now) ? date.data : null;
  return {
    ...NEW_BRIEF,
    kind: IDEA_KINDS.find((kind) => kind === query.kind) ?? NEW_BRIEF.kind,
    about: day ? `For ${localDayWords(day, now)}` : "",
    offerId: page.offers.find((o) => o.id === query.offer)?.id ?? null,
    keyDate: (day && page.keyDates.find((d) => d.from <= day && day <= d.to)?.key) || null,
  };
}

/**
 * As it's sent. An email goes to no channel, whatever was picked for posts before. A boat, offer or
 * key date that has left the page since it was picked is left out: its field shows none already.
 */
export const briefToSend = (
  form: BriefForm,
  page: Pick<StudioPage, "boats" | "offers" | "keyDates">
): BriefForm => ({
  ...form,
  channels: form.kind === "EMAIL" ? [] : form.channels,
  boatId: page.boats.find((b) => b.id === form.boatId)?.id ?? null,
  offerId: page.offers.find((o) => o.id === form.offerId)?.id ?? null,
  keyDate: page.keyDates.find((d) => d.key === form.keyDate)?.key ?? null,
});
