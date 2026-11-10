import { ShieldCheck } from "lucide-react";

/**
 * The first line of every guest thread, even an empty one: keep the trip's
 * messages and payments on KOS Yachts. A quiet icon and a grey sentence, no
 * box (the Boatsetter notice).
 */
export function SafetyLine() {
  return (
    <li className="flex items-start gap-3 pb-2">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
        <ShieldCheck aria-hidden className="size-5" strokeWidth={1.75} />
      </span>
      <p className="pt-2 text-meta text-muted-foreground">
        To protect your trip and your payment, keep messages and payments on KOS Yachts.
      </p>
    </li>
  );
}
