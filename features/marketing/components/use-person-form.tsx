"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { addPersonToList } from "@/features/marketing/marketing.actions";
import { ONLY_ADD, type AddPeopleForm } from "./add-people-form";
import { notAddedLine } from "./screen-words";

/**
 * Add people > One person: an email, and a name if the team has it. Someone
 * new joins the list and the sheet closes (`onAdded`). Someone already in KOS
 * is left as they are, and the sheet stays open to say where they stand
 * ("They unsubscribed on Wed, Oct 28. Only they can sign up again.").
 */
export function usePersonForm({ onAdded }: { onAdded: () => void }): AddPeopleForm {
  const router = useRouter();
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function clearAnswers() {
    setEmailError(null);
    setError(null);
    setNotice(null);
  }

  async function submit() {
    clearAnswers();
    setSaving(true);
    const result = await addPersonToList({ email, name }).catch(() => null);
    setSaving(false);
    if (!result?.success || !result.data) {
      const onEmail = result?.fieldErrors?.email?.[0] ?? null;
      setEmailError(onEmail);
      if (!onEmail) setError(result?.error ?? "Couldn't reach the server. Try again.");
      return;
    }
    if (result.data.result !== "ADDED") {
      setNotice(notAddedLine(result.data));
      return;
    }
    toast({ title: `${name.trim() || email.trim()} is on the mailing list` });
    onAdded();
    router.refresh();
  }

  return {
    description: ONLY_ADD,
    submitLabel: "Add person",
    savingLabel: "Adding…",
    saving,
    locked: saving,
    submitDisabled: email.trim() === "",
    error,
    notice,
    done: null,
    submit: () => void submit(),
    fields: (
      <>
        <Field label="Email" htmlFor="person-email" error={emailError}>
          <Input
            id="person-email"
            type="email"
            autoComplete="off"
            value={email}
            disabled={saving}
            aria-invalid={!!emailError}
            aria-describedby={emailError ? "person-email-message" : undefined}
            onChange={(e) => {
              setEmail(e.target.value);
              clearAnswers();
            }}
            placeholder="robin@example.com"
          />
        </Field>
        <Field label="Name" htmlFor="person-name" optional>
          <Input
            id="person-name"
            autoComplete="off"
            value={name}
            maxLength={120}
            disabled={saving}
            onChange={(e) => setName(e.target.value)}
            placeholder="Robin Shore"
          />
        </Field>
      </>
    ),
  };
}
