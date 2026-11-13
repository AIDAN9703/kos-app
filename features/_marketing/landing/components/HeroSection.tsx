import Image from "next/image";

/**
 * The home page's opener: one photo in a rounded frame, flush under the
 * nav (which has no line of its own on this page), with the headline over
 * it. The search pill (HeroSearchDock) is pulled up over the photo's lower
 * part, which is why the words sit above the middle.
 */
export default function HeroSection() {
  return (
    <section className="bg-white px-2.5 sm:px-4" aria-label="Find a boat">
      <div className="relative isolate h-[540px] overflow-hidden rounded-[1.75rem] bg-primary sm:h-[640px] sm:rounded-[2.25rem] lg:h-[720px]">
        <Image
          src="/images/hero-bg.jpg"
          alt="A motor yacht cruising past the Miami skyline"
          fill
          priority
          sizes="100vw"
          quality={85}
          className="-z-20 object-cover object-[center_38%]"
        />
        {/* A touch of shade behind the words only; the photo stays bright. */}
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_50%_36%,rgba(4,18,32,0.14),transparent_60%)]"
        />

        {/* Bottom padding keeps the words clear of the search pulled up below. */}
        <div className="flex h-full flex-col items-center justify-center px-5 pb-[10rem] text-center text-white sm:pb-[12rem]">
          <h1 className="animate-fade-in-up max-w-4xl font-display text-[clamp(2.5rem,7vw,5.75rem)] leading-[1] font-black tracking-[-0.03em] text-balance [text-shadow:0_2px_30px_rgba(0,12,28,0.55),0_1px_4px_rgba(0,12,28,0.35)]">
            Your day on the water starts here.
          </h1>
          <p className="animate-fade-in-up mt-4 text-base font-medium text-white/90 [animation-delay:150ms] [text-shadow:0_1px_12px_rgba(0,12,28,0.6)] sm:mt-5 sm:text-xl">
            Private yacht charters in Miami and beyond.
          </p>
        </div>
      </div>
    </section>
  );
}
