import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The Club page's picture: a yacht under the sun, with a few gold sparks for
 * the points. Drawn in the theme's own colours (navy, gold, the page's
 * white), so it follows the theme. Decorative: screen readers skip it.
 */
export function ClubIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 220" aria-hidden className={cn("block", className)}>
      <circle cx="160" cy="112" r="98" className="fill-background" />

      {/* The sun, and the sparks around it. */}
      <circle cx="226" cy="66" r="22" className="fill-gold-accent" />
      <g className="fill-gold-accent">
        <path d="M72 52l3.4 8.6L84 64l-8.6 3.4L72 76l-3.4-8.6L60 64l8.6-3.4Z" />
        <path d="M118 30l2.2 5.8L126 38l-5.8 2.2L118 46l-2.2-5.8L110 38l5.8-2.2Z" opacity=".7" />
        <path
          d="M262 118l2.2 5.8L270 126l-5.8 2.2L262 134l-2.2-5.8L254 126l5.8-2.2Z"
          opacity=".7"
        />
      </g>

      {/* The far swell, behind the boat. */}
      <path
        d="M44 150q19-10 38 0t38 0 38 0 38 0 38 0 38 0"
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
        className="stroke-primary/25"
      />

      {/* The yacht, bow to the right. */}
      <g transform="translate(70 80)" strokeLinejoin="round" strokeLinecap="round">
        <path d="M80 14V1" strokeWidth="2.5" className="stroke-primary" />
        <path d="M80 1l15 4.5L80 10Z" className="fill-gold-accent" />
        <path
          d="M58 27l4-13h35q5 0 8 4l7 9Z"
          strokeWidth="2.5"
          className="fill-background stroke-primary"
        />
        <path
          d="M33 50l8-20q2-4 7-4h57q8 0 14 5l21 16Z"
          strokeWidth="2.5"
          className="fill-background stroke-primary"
        />
        <path d="M50 34h53q6 0 10 4l7 6H46Z" className="fill-primary" />
        <path d="M68 34v10M88 34v10" strokeWidth="2" className="stroke-background" />
        <path d="M2 50L178 43c-6 20-20 33-40 35H32C18 78 8 67 2 50Z" className="fill-primary" />
        <path
          d="M9 58c52 4 112 2 160-7"
          fill="none"
          strokeWidth="2.5"
          className="stroke-gold-accent"
        />
      </g>

      {/* The near water, over the hull's foot. */}
      <path
        d="M28 164q22-12 44 0t44 0 44 0 44 0 44 0 44 0"
        fill="none"
        strokeWidth="4"
        strokeLinecap="round"
        className="stroke-primary"
      />
      <path
        d="M70 182q18-9 36 0t36 0 36 0 36 0"
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
        className="stroke-primary/30"
      />
    </svg>
  );
}
