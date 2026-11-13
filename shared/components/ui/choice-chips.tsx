import { cn } from "@/shared/lib/utils/general-utils";

/**
 * Pick one of a few: side-by-side chips, each a name over a short second
 * line, the picked one filled navy. They're radio buttons underneath, so the
 * arrow keys move between them.
 *
 *   <ChoiceChips label="Length" name="length" value={rateId} onChange={setRateId}
 *     options={[{ value: "r1", label: "4 hours", hint: "$3,640" }, …]} />
 */
export function ChoiceChips<T extends string>({
  label,
  name,
  options,
  value,
  onChange,
}: {
  /** What's being picked, for screen readers. */
  label: string;
  /** The radio group's name; unique on the page. */
  name: string;
  options: { value: T; label: string; hint: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className={cn("grid gap-2", options.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className="group cursor-pointer rounded-control bg-secondary px-2 py-2 text-center text-secondary-foreground transition-colors hover:bg-secondary-hover has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2"
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          <span className="block text-meta font-semibold">{option.label}</span>
          <span className="block text-caption text-muted-foreground tabular-nums group-has-checked:text-primary-foreground/80">
            {option.hint}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
