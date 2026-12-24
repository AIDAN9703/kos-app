"use client";

import { ArrowUp } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { MESSAGE_MAX_LENGTH, messageBodySchema } from "../chat.validation";

/**
 * Where a thread's next message is written: a rounded box holding one line
 * that grows as it fills (up to 160px, then it scrolls) and the round Send,
 * faded until there are words. On a phone it's docked above the home bar.
 * Enter sends and Shift+Enter starts a new line; on a touch screen Enter
 * starts a new line and Send sends. `onSend` gets the trimmed words and
 * says what went wrong, if anything: an unsent message goes back in the
 * field with the error under it; `note` says where it goes when that isn't
 * the thread alone. `glass` draws the phone's rule in the
 * staff panel's hairline.
 */
export function ChatComposer({
  placeholder,
  onSend,
  glass = false,
  note = null,
}: {
  placeholder: string;
  onSend: (body: string) => Promise<string | null>;
  glass?: boolean;
  note?: string | null;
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
      className={cn(
        "shrink-0 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] max-lg:border-t lg:px-8 lg:pb-6",
        glass ? "max-lg:border-glass-border" : "max-lg:border-border"
      )}
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <div className="mx-auto max-w-[720px]">
        <div className="flex items-end gap-2 rounded-bubble border border-input bg-field py-1.5 pl-4 pr-1.5 focus-within:border-foreground focus-within:ring-1 focus-within:ring-foreground">
          {/*
            A bare textarea, not the shared Textarea: a chat line is one row that grows,
            with no outline, resize grip or fixed height. 16px everywhere, so iOS doesn't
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
            className="block max-h-40 min-h-9 w-full resize-none bg-transparent py-1.5 text-body text-foreground outline-none placeholder:text-muted-foreground"
          />
          <Button
            type="submit"
            size="icon"
            aria-label="Send"
            disabled={draft.trim() === ""}
            className="size-9"
          >
            <ArrowUp strokeWidth={1.75} />
          </Button>
        </div>
        {error ? (
          <p id={errorId} role="alert" className="px-4 pt-2 text-meta text-destructive">
            {error}
          </p>
        ) : note ? (
          <p className="px-4 pt-2 text-meta text-muted-foreground">{note}</p>
        ) : null}
      </div>
    </form>
  );
}
