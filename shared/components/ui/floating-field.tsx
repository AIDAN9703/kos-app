import * as React from "react";

import { cn } from "@/shared/lib/utils/general-utils";

/**
 * A text field with its label inside it: the label rests where the text
 * will go, and slides up out of the way once the field is focused or
 * filled. One hairline under the field instead of a box.
 *
 * For open, roomy forms (an inquiry, a sign-up). Dense product forms keep
 * `Field` + `Input`, whose label is always in view.
 *
 *   <FloatingInput label="Your name" name="name" error={errors.name} />
 *   <FloatingTextarea label="Anything else?" name="notes" rows={3} />
 *   <FloatingInput label="Email" type="email" tone="onDark" />   // on a navy band
 */

/** `default` follows the page's theme; `onDark` is for a navy or photo band. */
type Tone = "default" | "onDark";

const TONES: Record<Tone, { control: string; label: string; error: string }> = {
  default: {
    control:
      "border-input text-foreground hover:border-foreground/60 focus:border-ring aria-invalid:border-destructive",
    label: "text-muted-foreground peer-focus:text-foreground peer-aria-invalid:text-destructive",
    error: "text-destructive",
  },
  // The theme's red is too dark to read on navy, so errors here are a lighter one.
  onDark: {
    control:
      "border-white/25 text-white hover:border-white/50 focus:border-gold-glow aria-invalid:border-red-300",
    label: "text-white/55 peer-focus:text-gold-glow peer-aria-invalid:text-red-300",
    error: "text-red-300",
  },
};

/** 16px text at every width, so iOS never zooms; the top padding is the lifted label's room. */
const controlClass =
  "peer block w-full rounded-none border-0 border-b bg-transparent px-0 pt-6 pb-2 text-body outline-none transition-colors placeholder:text-transparent focus:ring-0 disabled:cursor-not-allowed disabled:opacity-50";

const labelClass = "pointer-events-none absolute left-0 transition-all duration-200";
/** Where the label sits once it has moved out of the way. */
const lifted = "top-0.5 text-xs";
/** Resting in the field until it is focused or has something in it. */
const resting =
  "top-6 text-body peer-focus:top-0.5 peer-focus:text-xs peer-[:not(:placeholder-shown)]:top-0.5 peer-[:not(:placeholder-shown)]:text-xs";

/** These show their own format ("mm/dd/yyyy") while empty, so the label can never rest in them. */
const SHOWS_OWN_FORMAT = new Set(["date", "time", "datetime-local", "month", "week"]);

interface FloatingProps {
  label: React.ReactNode;
  /** Shown under the field, which also turns red. */
  error?: React.ReactNode;
  tone?: Tone;
}

/** The label and the error around a control; `children` is the control itself. */
function Frame({
  id,
  label,
  error,
  tone,
  alwaysLifted = false,
  className,
  children,
}: FloatingProps & {
  id: string;
  alwaysLifted?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="relative">
        {children}
        <label
          htmlFor={id}
          className={cn(
            labelClass,
            TONES[tone ?? "default"].label,
            alwaysLifted ? lifted : resting
          )}
        >
          {label}
        </label>
      </div>
      {error ? (
        <p id={`${id}-message`} className={cn("mt-1.5 text-xs", TONES[tone ?? "default"].error)}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** What the control itself needs from the frame: its look, and its error wiring. */
function controlProps(id: string, tone: Tone, error: React.ReactNode) {
  return {
    id,
    // A lone space: never seen, but it tells the label when the field is empty.
    placeholder: " ",
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${id}-message` : undefined,
    className: cn(controlClass, TONES[tone].control),
  } as const;
}

function FloatingInput({
  label,
  error,
  tone = "default",
  className,
  id,
  type,
  ...props
}: FloatingProps & Omit<React.ComponentProps<"input">, "placeholder">) {
  const autoId = React.useId();
  const fieldId = id ?? autoId;
  return (
    <Frame
      id={fieldId}
      label={label}
      error={error}
      tone={tone}
      alwaysLifted={type !== undefined && SHOWS_OWN_FORMAT.has(type)}
      className={className}
    >
      <input
        type={type}
        data-slot="floating-input"
        {...props}
        {...controlProps(fieldId, tone, error)}
      />
    </Frame>
  );
}

function FloatingTextarea({
  label,
  error,
  tone = "default",
  className,
  id,
  rows = 3,
  ...props
}: FloatingProps & Omit<React.ComponentProps<"textarea">, "placeholder">) {
  const autoId = React.useId();
  const fieldId = id ?? autoId;
  const control = controlProps(fieldId, tone, error);
  return (
    <Frame id={fieldId} label={label} error={error} tone={tone} className={className}>
      <textarea
        rows={rows}
        data-slot="floating-textarea"
        {...props}
        {...control}
        className={cn(control.className, "resize-none")}
      />
    </Frame>
  );
}

export { FloatingInput, FloatingTextarea };
