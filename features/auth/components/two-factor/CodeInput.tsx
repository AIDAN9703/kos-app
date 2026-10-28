"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/shared/lib/utils/general-utils";

const CODE_LENGTH = 6;

/**
 * Six digit boxes over one real input (typing, paste, and the browser's
 * one-time-code autofill). Adapted from the sign-in OtpInput for the admin's
 * glass panels and dialogs.
 */
export function CodeInput({
  value,
  onChange,
  onComplete,
  disabled,
  autoFocus = true,
  label = "Authenticator code",
}: {
  value: string;
  onChange: (value: string) => void;
  /** Called with the code when the sixth digit goes in. */
  onComplete?: (code: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  label?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const apply = (raw: string) => {
    const code = raw.replace(/\D/g, "").slice(0, CODE_LENGTH);
    onChange(code);
    if (code.length === CODE_LENGTH && code !== value) onComplete?.(code);
  };

  return (
    <div className="group relative">
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={CODE_LENGTH}
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => apply(e.target.value)}
        onPaste={(e) => {
          e.preventDefault();
          apply(e.clipboardData.getData("text"));
        }}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        className="absolute inset-0 z-10 h-full w-full cursor-text border-0 bg-transparent text-2xl text-transparent caret-transparent outline-none selection:bg-transparent disabled:cursor-not-allowed"
      />
      <div className="flex gap-2" onClick={() => inputRef.current?.focus()} aria-hidden>
        {Array.from({ length: CODE_LENGTH }).map((_, index) => {
          const digit = value[index] ?? "";
          const isActive = !disabled && value.length === index;
          return (
            <div
              key={index}
              className={cn(
                // The look of the other form controls (fieldClass): the theme's field fill and outline, a gold ring on the box being typed in.
                "flex h-14 flex-1 items-center justify-center rounded-xl border border-input bg-field text-2xl font-semibold tabular-nums text-foreground transition-[border-color,box-shadow]",
                isActive &&
                  "group-focus-within:border-ring group-focus-within:ring-[3px] group-focus-within:ring-ring/20",
                disabled && "opacity-60"
              )}
            >
              {digit}
            </div>
          );
        })}
      </div>
    </div>
  );
}
