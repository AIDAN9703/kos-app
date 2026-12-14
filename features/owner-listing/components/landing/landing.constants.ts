/**
 * Shared by the landing page (a server component) and its hero (a client
 * one), so it lives in a plain module: a server file can't read a string
 * out of a "use client" file.
 */

/** The gold call to action: the page's one strong accent. */
export const goldButton =
  "inline-flex h-12 items-center justify-center gap-2 rounded-full bg-gold-glow px-7 text-[15px] font-bold text-primary shadow-[0_8px_24px_-10px_rgba(178,163,122,0.9)] transition-[background-color,transform] hover:bg-[#cdbd85] active:scale-[0.98] disabled:opacity-60";

/** The closing band's id: the sticky bar steps aside once it's on screen. */
export const CLOSING_CTA_ID = "list-cta-end";
