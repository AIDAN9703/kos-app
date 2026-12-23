"use client";

import { useState } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { addPersonToList } from "@/features/marketing/marketing.actions";
import { emailProblem, ONLY_ADD, type AddPeopleForm } from "./add-people-form";
import { focusField } from "./focus-field";
import { notAddedLine } from "./screen-words";

const EMAIL_ID = "person-email";

/**
 * Add contacts > Single contact: an email, and a name if the team has it.
 * Someone new joins the list and the sheet closes (`onAdded`). Someone
 * already in KOS is left as they are, and the sheet stays open to say where
 * they stand ("This contact unsubscribed on Wed, Oct 28. Only the contact can
 * resubscribe."). A bad address says so under the field, with the cursor in it.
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

  function refuseEmail(message: string) {
    // On screen first: the field can't take the cursor while it's disabled.
    flushSync(() => {
      setSaving(false);
      setEmailError(message);
    });
    focusField(EMAIL_ID);
  }

  async function submit() {
    clearAnswers();
    const problem = emailProblem(email);
    if (problem) return refuseEmail(problem);
    setSaving(true);
    const result = await addPersonToList({ email, name }).catch(() => null);
    const onEmail = result?.fieldErrors?.email?.[0];
    if (onEmail) return refuseEmail(onEmail);
    setSaving(false);
    if (!result?.success || !result.data) {
      setError(result?.error ?? "Couldn't reach the server. Try again.");
      return;
    }
    if (result.data.result !== "ADDED") {
      setNotice(notAddedLine(result.data));
      return;
    }
    toast({ title: `${name.trim() || email.trim()} added to the mailing list` });
    onAdded();
    router.refresh();
  }

  return {
    description: ONLY_ADD,
    submitLabel: "Add contact",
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
        <Field label="Email" htmlFor={EMAIL_ID} required error={emailError}>
          <Input
            id={EMAIL_ID}
            type="email"
            autoComplete="off"
            value={email}
            disabled={saving}
            aria-invalid={!!emailError}
            aria-describedby={emailError ? `${EMAIL_ID}-message` : undefined}
            onChange={(e) => {
              setEmail(e.target.value);
              clearAnswers();
            }}
            placeholder="robin@example.com"
          />
        </Field>
        <Field label="Name" htmlFor="person-name">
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
