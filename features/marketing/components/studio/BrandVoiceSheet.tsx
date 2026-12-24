"use client";

import { useState } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { z } from "zod";
import { saveBrandVoice } from "@/features/marketing/studio.actions";
import {
  AVOID_MAX,
  brandVoiceSchema,
  HASHTAGS_MAX,
  SAMPLE_MAX,
  SAMPLES_MAX,
  VOICE_MAX,
  type BrandVoice,
} from "@/features/marketing/studio.validation";
import { FormSheet } from "@/shared/components/FormSheet";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { focusField } from "../focus-field";
import { useFocusBack } from "../posts/use-focus-back";

type FieldErrors = Partial<Record<keyof BrandVoice, string[]>>;

const FIELD_ID: Record<keyof BrandVoice, string> = {
  voice: "voice-tone",
  avoid: "voice-avoid",
  samples: "voice-samples",
  hashtags: "voice-hashtags",
};
const FIELDS = Object.keys(FIELD_ID) as (keyof BrandVoice)[];
const sampleId = (index: number) => `${FIELD_ID.samples}-${index}`;
const ADD_ID = "voice-add-sample";

/** "yachtcharter, miami" as it's typed, with or without the # and the comma. */
const hashtagsIn = (typed: string): string[] => typed.split(/[\s,]+/).filter(Boolean);

/** How KOS sounds, in a side sheet: what every idea and caption is written with. */
export function BrandVoiceSheet({ voice, onClose }: { voice: BrandVoice; onClose: () => void }) {
  const router = useRouter();
  const { toast } = useToast();
  useFocusBack();
  const [form, setForm] = useState(() => ({ ...voice, hashtags: voice.hashtags.join(", ") }));
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const errorOf = (field: keyof BrandVoice) => errors[field]?.[0] ?? null;

  function set(change: Partial<typeof form>) {
    setForm((f) => ({ ...f, ...change }));
    const fixed = Object.fromEntries(Object.keys(change).map((field) => [field, undefined]));
    setErrors((e) => ({ ...e, ...fixed }));
    setError(null);
  }

  /** Says what's wrong under each field, with the cursor in the first one. */
  function refuse(wrong: FieldErrors) {
    flushSync(() => setErrors(wrong));
    const first = FIELDS.find((field) => wrong[field]);
    if (first) focusField(first === "samples" ? sampleId(0) : FIELD_ID[first]);
  }

  async function submit() {
    if (saving) return;
    setError(null);
    const typed = { ...form, hashtags: hashtagsIn(form.hashtags) };
    const checked = brandVoiceSchema.safeParse(typed);
    if (!checked.success) return refuse(z.flattenError(checked.error).fieldErrors);
    setSaving(true);
    const result = await saveBrandVoice(typed).catch(() => null);
    setSaving(false);
    if (!result?.success) {
      if (result?.fieldErrors) return refuse(result.fieldErrors);
      return setError(result?.error ?? "Couldn't reach the server. Try again.");
    }
    toast({ title: "Brand voice saved" });
    onClose();
    router.refresh();
  }

  const { samples } = form;
  return (
    <FormSheet
      open
      onOpenChange={(open) => !open && !saving && onClose()}
      title="Brand voice"
      description="Applied to every idea and caption."
      submitLabel="Save changes"
      savingLabel="Saving…"
      saving={saving}
      error={error}
      noValidate
      onSubmit={() => void submit()}
    >
      <Field label="Voice" htmlFor={FIELD_ID.voice} error={errorOf("voice")}>
        <Textarea
          id={FIELD_ID.voice}
          rows={5}
          value={form.voice}
          maxLength={VOICE_MAX}
          placeholder="Calm, warm and concrete. Short sentences."
          aria-invalid={!!errorOf("voice")}
          aria-describedby={`${FIELD_ID.voice}-message`}
          onChange={(e) => set({ voice: e.target.value })}
        />
      </Field>
      <Field label="Words to avoid" htmlFor={FIELD_ID.avoid} error={errorOf("avoid")}>
        <Textarea
          id={FIELD_ID.avoid}
          rows={3}
          value={form.avoid}
          maxLength={AVOID_MAX}
          placeholder="Luxury, unforgettable, bargain"
          aria-invalid={!!errorOf("avoid")}
          aria-describedby={`${FIELD_ID.avoid}-message`}
          onChange={(e) => set({ avoid: e.target.value })}
        />
      </Field>
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-1.5 text-meta font-medium text-foreground/85">Sample captions</legend>
        <p id={`${FIELD_ID.samples}-message`} className="-mt-1 text-xs text-muted-foreground">
          {errorOf("samples") ? (
            <span className="text-destructive">{errorOf("samples")}</span>
          ) : (
            "Paste captions from your own accounts."
          )}
        </p>
        {samples.map((sample, i) => (
          <div key={i} className="flex items-start gap-2">
            <Textarea
              id={sampleId(i)}
              rows={3}
              value={sample}
              maxLength={SAMPLE_MAX}
              aria-label={`Sample caption ${i + 1}`}
              aria-describedby={`${FIELD_ID.samples}-message`}
              onChange={(e) =>
                set({ samples: samples.map((s, n) => (n === i ? e.target.value : s)) })
              }
            />
            <Button
              type="button"
              variant="glass"
              size="icon-round"
              aria-label={`Remove sample caption ${i + 1}`}
              onClick={() => {
                flushSync(() => set({ samples: samples.filter((_, n) => n !== i) }));
                focusField(ADD_ID);
              }}
            >
              <X />
            </Button>
          </div>
        ))}
        {samples.length < SAMPLES_MAX ? (
          <Button
            id={ADD_ID}
            type="button"
            variant="glass"
            size="pill-sm"
            className="self-start"
            onClick={() => {
              flushSync(() => set({ samples: [...samples, ""] }));
              focusField(sampleId(samples.length));
            }}
          >
            <Plus />
            Add caption
          </Button>
        ) : null}
      </fieldset>
      <Field
        label="Default hashtags"
        htmlFor={FIELD_ID.hashtags}
        hint={`Up to ${HASHTAGS_MAX}, separated by commas.`}
        error={errorOf("hashtags")}
      >
        <Input
          id={FIELD_ID.hashtags}
          value={form.hashtags}
          autoComplete="off"
          autoCapitalize="none"
          placeholder="yachtcharter, miamiboating"
          aria-invalid={!!errorOf("hashtags")}
          aria-describedby={`${FIELD_ID.hashtags}-message`}
          onChange={(e) => set({ hashtags: e.target.value })}
        />
      </Field>
    </FormSheet>
  );
}
