"use client";

import { ArrowUp } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { Button } from "@/shared/components/ui/button";
import { MESSAGE_MAX_LENGTH, messageBodySchema } from "../chat.validation";

/**
 * Where a thread's next message is written: one line that grows as it
 * fills (up to 160px, then it scrolls), and the round Send beside it.
 * Enter sends and Shift+Enter starts a new line; on a touch screen Enter
 * starts a new line and Send sends. `onSend` gets the trimmed words and
 * says what went wrong, if anything: an unsent message goes back in the
 * field with the error under it.
 */
export function ChatComposer({
  placeholder,
  onSend,
}: {
  placeholder: string;
  onSend: (body: string) => Promise<string | null>;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const field = useRef<HTMLTextAreaElement>(null);
  const errorId = useId();

  // Grow with the words: back to one line first, so deleting shrinks it again.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);

  function send() {
    const body = messageBodySchema.safeParse(draft);
    if (!body.success) {
      setError(body.error.issues[0]?.message ?? null);
      return;
    }
    setDraft("");
    setError(null);
    startTransition(async () => {
      const failed = await onSend(body.data);
      if (!failed) return;
      // Unsent: the words go back in the field, unless something new is being written there.
      setDraft((current) => current || body.data);
      setError(failed);
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    // A phone's keyboard has no Shift+Enter: there, Enter is a new line and Send sends.
    if (window.matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault();
    send();
  }

  return (
    <form
      className="shrink-0 border-t border-border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <div className="flex items-end gap-2">
        <div className="flex min-w-0 flex-1 rounded-3xl bg-muted px-4 py-2 focus-within:ring-1 focus-within:ring-primary/40">
          {/*
            A bare textarea, not the shared Textarea: a chat line is one row that grows,
            with no outline, resize grip or fixed height. 16px on phones, so iOS doesn't
            zoom in on focus.
          */}
          <textarea
            ref={field}
            rows={1}
            aria-label="Message"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            placeholder={placeholder}
            value={draft}
            maxLength={MESSAGE_MAX_LENGTH}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            className="block max-h-40 w-full resize-none bg-transparent text-base leading-6 text-foreground outline-none placeholder:text-muted-foreground lg:text-[15px]"
          />
        </div>
        <Button
          type="submit"
          size="icon-round"
          aria-label="Send"
          disabled={draft.trim() === ""}
          className="mb-0.5 max-lg:size-10"
        >
          <ArrowUp />
        </Button>
      </div>
      {error ? (
        <p id={errorId} role="alert" className="px-4 pt-1.5 text-[13px] text-destructive">
          {error}
        </p>
      ) : (
        <p className="hidden px-4 pt-1.5 text-xs text-muted-foreground lg:block">
          Enter to send · Shift+Enter for a new line
        </p>
      )}
    </form>
  );
}
