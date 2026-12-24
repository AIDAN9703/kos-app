"use client";

import { useState } from "react";
import { flushSync } from "react-dom";
import { z } from "zod";
import { aiFailureWords } from "@/features/ai/domain/ai-words";
import { IDEA_THEMES } from "@/features/marketing/domain/brand";
import type { StudioPage } from "@/features/marketing/studio.types";
import {
  ABOUT_MAX,
  briefSchema,
  IDEA_KINDS,
  type BriefInput,
} from "@/features/marketing/studio.validation";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";
import { focusField } from "../focus-field";
import { ChannelPicker } from "../posts/ChannelIcons";
import { BoatPicker } from "./BoatPicker";
import { briefToSend, type BriefForm as Brief } from "./brief";
import { keyDateDays, KIND_LABEL } from "./studio-words";

type FieldErrors = Partial<Record<keyof Brief, string[]>>;

/** Each field's control, in the order they're in the form. */
const FIELD_ID: Record<keyof Brief, string> = {
  kind: "brief-kind",
  about: "brief-about",
  channels: "brief-channels",
  theme: "brief-theme",
  boatId: "brief-boat",
  offerId: "brief-offer",
  keyDate: "brief-key-date",
};
const FIELDS = Object.keys(FIELD_ID) as (keyof Brief)[];
const GENERATE_ID = "brief-generate";

/** Why nothing was written: a sentence, or one under each field it's about. */
export interface NotWritten {
  message: string;
  fieldErrors?: Record<string, string[]>;
}

/**
 * New ideas: what to write and what about. Everything but the channels can stay as it is, and it
 * all stays as it was after a run.
 */
export function BriefForm({
  page,
  start,
  writing,
  now,
  onGenerate,
  onEditVoice,
}: {
  page: Pick<StudioPage, "ready" | "boats" | "offers" | "keyDates" | "voiceSaved">;
  start: Brief;
  writing: boolean;
  now: Date;
  /** Null once the ideas are there. */
  onGenerate: (brief: BriefInput) => Promise<NotWritten | null>;
  onEditVoice: () => void;
}) {
  const [form, setForm] = useState(start);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const errorOf = (field: keyof Brief) => errors[field]?.[0] ?? null;

  function set(change: Partial<Brief>) {
    setForm((f) => ({ ...f, ...change }));
    const fixed = Object.fromEntries(Object.keys(change).map((field) => [field, undefined]));
    setErrors((e) => ({ ...e, ...fixed }));
    setProblem(null);
  }

  /** Says what's wrong under each field, with the cursor in the first one. False: it's about none. */
  function refuse(wrong: FieldErrors): boolean {
    const first = FIELDS.find((field) => wrong[field]);
    if (!first) return false;
    flushSync(() => setErrors(wrong));
    focusField(FIELD_ID[first]);
    return true;
  }

  async function submit() {
    if (writing || !page.ready) return;
    setProblem(null);
    setErrors({});
    const brief = briefToSend(form, page);
    const checked = briefSchema.safeParse(brief);
    if (!checked.success) return void refuse(z.flattenError(checked.error).fieldErrors);
    const failed = await onGenerate(brief);
    if (!failed || refuse(failed.fieldErrors ?? {})) return;
    flushSync(() => setProblem(failed.message));
    // Locked while it was writing, the button let go of the keyboard.
    if (document.activeElement === document.body) focusField(GENERATE_ID);
  }

  return (
    <GlassPanel title="New ideas">
      {page.ready ? null : (
        <Notice tone="warning" className="text-sm">
          {aiFailureWords("NOT_SET_UP", "Idea Studio")}
        </Notice>
      )}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="@container flex flex-col gap-4"
      >
        <Field label="Content type">
          <SegmentedPills
            label="Content type"
            fill
            options={IDEA_KINDS.map((kind) => ({ value: kind, label: KIND_LABEL[kind] }))}
            value={form.kind}
            onChange={(kind) => set({ kind })}
          />
        </Field>
        <Field
          label="Brief"
          htmlFor={FIELD_ID.about}
          hint="Leave out customer names and contact details."
          error={errorOf("about")}
        >
          <Textarea
            id={FIELD_ID.about}
            rows={3}
            value={form.about}
            maxLength={ABOUT_MAX}
            placeholder="Bachelorette weekend, March, up to 12 guests"
            aria-invalid={!!errorOf("about")}
            aria-describedby={`${FIELD_ID.about}-message`}
            onChange={(e) => set({ about: e.target.value })}
          />
        </Field>
        {form.kind === "POST" ? (
          <Field label="Channels" htmlFor={FIELD_ID.channels} required error={errorOf("channels")}>
            <ChannelPicker
              id={FIELD_ID.channels}
              value={form.channels}
              invalid={!!errorOf("channels")}
              onChange={(channels) => set({ channels })}
            />
          </Field>
        ) : null}
        <div className="grid items-start gap-4 @[18rem]:grid-cols-2">
          <Choice
            id={FIELD_ID.theme}
            label="Theme"
            none="Any theme"
            options={IDEA_THEMES.map((theme) => ({ value: theme, label: theme }))}
            value={form.theme}
            error={errorOf("theme")}
            onChange={(theme) => set({ theme })}
          />
          <Field label="Boat" htmlFor={FIELD_ID.boatId} error={errorOf("boatId")}>
            <BoatPicker
              id={FIELD_ID.boatId}
              boats={page.boats}
              value={form.boatId}
              invalid={!!errorOf("boatId")}
              onChange={(boatId) => set({ boatId })}
            />
          </Field>
          <Choice
            id={FIELD_ID.offerId}
            label="Promo code"
            none={page.offers.length > 0 ? "No offer" : "No active offers"}
            options={page.offers.map((o) => ({ value: o.id, label: o.code, detail: o.gives }))}
            value={form.offerId}
            error={errorOf("offerId")}
            onChange={(offerId) => set({ offerId })}
          />
          <Choice
            id={FIELD_ID.keyDate}
            label="Key date"
            none="None"
            options={page.keyDates.map((d) => ({
              value: d.key,
              label: d.name,
              detail: keyDateDays(d, now),
            }))}
            value={form.keyDate}
            error={errorOf("keyDate")}
            onChange={(keyDate) => set({ keyDate })}
          />
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
          <p className="min-w-0 text-sm">
            <span className="text-muted-foreground">Brand voice:</span>{" "}
            {page.voiceSaved ? "Custom" : "Default"}
          </p>
          <Button type="button" variant="glass" size="pill-sm" onClick={onEditVoice}>
            Edit<span className="sr-only"> brand voice</span>
          </Button>
        </div>
        {problem ? (
          <Notice tone="warning" role="alert" className="text-sm">
            {problem}
          </Notice>
        ) : null}
        <Button
          id={GENERATE_ID}
          type="submit"
          size="pill"
          className="w-full"
          disabled={writing || !page.ready}
        >
          {writing ? "Generating…" : "Generate ideas"}
        </Button>
      </form>
    </GlassPanel>
  );
}

const NONE = "none";

/** One of a list, or none, which has a name of its own. With nothing in the list it's locked. */
function Choice<T extends string>({
  id,
  label,
  none,
  options,
  value,
  error,
  onChange,
}: {
  id: string;
  label: string;
  none: string;
  options: { value: T; label: string; detail?: string }[];
  value: T | null;
  error: string | null;
  onChange: (value: T | null) => void;
}) {
  const picked = options.find((o) => o.value === value) ?? null;
  return (
    <Field label={label} htmlFor={id} error={error}>
      <Select
        value={picked?.value ?? NONE}
        disabled={options.length === 0}
        onValueChange={(next) =>
          next && onChange(options.find((o) => o.value === next)?.value ?? null)
        }
      >
        <SelectTrigger id={id} aria-invalid={error !== null} aria-describedby={`${id}-message`}>
          {/* The words as children: Radix fills SelectValue only after hydration. */}
          <SelectValue>{picked?.label ?? none}</SelectValue>
        </SelectTrigger>
        <SelectContent className="max-w-[calc(100vw-2rem)]">
          <SelectItem value={NONE}>{none}</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
              {o.detail ? <span className="text-muted-foreground"> · {o.detail}</span> : null}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
