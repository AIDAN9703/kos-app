"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import { Textarea } from "@/shared/components/ui/textarea";
import { reportCharterProblemAction, reportProblemByLinkAction } from "../owner.actions";
import { REPORT_PROBLEM_MAX } from "../owner-charter-page";
import type { AnswerVia } from "./AnswerButtons";

/**
 * "Problem with this charter? Tell KOS" (PORTALS 9.11). Tell KOS opens a box
 * for what's wrong; Send logs it on the trip's timeline and alerts the KOS
 * team. KOS's phone stays one tap away for anything that can't wait.
 */
export function ReportProblem({ via, kosPhone }: { via: AnswerVia; kosPhone: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const phone = (
    <a
      href={`tel:${kosPhone.replace(/[^\d+]/g, "")}`}
      className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      Call {kosPhone}
    </a>
  );

  function send() {
    setError(null);
    start(async () => {
      const result =
        via.kind === "portal"
          ? await reportCharterProblemAction({ tripBoatId: via.tripBoatId, message })
          : await reportProblemByLinkAction(via.token, { message });
      if (!result.success) {
        setError(result.error ?? "Couldn't send that to KOS.");
        return;
      }
      setDone(true);
    });
  }

  if (done) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm font-medium text-foreground">
          Sent. KOS will be in touch.
        </p>
        {phone}
      </div>
    );
  }

  if (!open) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium text-foreground">Problem with this charter?</p>
        <Button
          type="button"
          variant="glass"
          className="h-10 border-0 px-5"
          onClick={() => setOpen(true)}
        >
          Tell KOS
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Field label="What's wrong?" htmlFor="charter-problem" error={error}>
        <Textarea
          id="charter-problem"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={REPORT_PROBLEM_MAX}
          autoFocus
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "charter-problem-message" : undefined}
          placeholder="The boat needs a repair before this trip"
        />
      </Field>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {phone}
        <div className="grid grid-cols-2 gap-2.5">
          <Button
            type="button"
            variant="glass"
            className="h-10 border-0 px-5"
            disabled={pending}
            onClick={() => {
              setOpen(false);
              setError(null);
            }}
          >
            Back
          </Button>
          <Button
            type="button"
            className="h-10 rounded-full px-5 font-semibold"
            disabled={pending || message.trim().length === 0}
            onClick={send}
          >
            {pending ? <Loader2 aria-hidden className="size-4 animate-spin" /> : "Send"}
          </Button>
        </div>
      </div>
    </div>
  );
}
