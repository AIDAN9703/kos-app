import Image from "next/image";
import Link from "next/link";
import { getPlaces } from "@/features/search/places.data";
import { isProductionDeployment } from "@/shared/lib/config";

/** Where the island photo sits in its frame (cqw and cqh are the frame's own width and height). */
const PHOTO_WIDTH = "max(100cqw, 170cqh)";
const PHOTO_PLACE = {
  width: PHOTO_WIDTH,
  top: `calc(65cqh - 0.3675 * ${PHOTO_WIDTH})`,
};

/**
 * The photo. The island one is on trial (Aidan, 2026-12-30): dev shows it, and the live site
 * keeps the Miami skyline until Luke has seen it on dev. When he says yes, the first branch
 * and `hero-bg.jpg` go; if no, the second and `hero-island.jpg`.
 */
function HeroPhoto() {
  if (isProductionDeployment()) {
    return (
      <Image
        src="/images/hero-bg.jpg"
        alt="A motor yacht cruising past the Miami skyline"
        fill
        priority
        sizes="100vw"
        quality={85}
        className="-z-20 object-cover object-[center_38%]"
      />
    );
  }
  // Placed by its yacht, not by its edges: the yacht's middle (49% down the photo) sits
  // 61.5% down the frame at every screen width, so it stays between the words and the
  // search bar. The photo is never narrower than 1.7 frame heights, which keeps it covering
  // the frame on a phone.
  return (
    <div className="absolute left-1/2 -z-20 aspect-[4/3] -translate-x-1/2" style={PHOTO_PLACE}>
      <Image
        src="/images/hero-island.jpg"
        alt="A yacht at anchor off a green island, under a clear blue sky"
        fill
        priority
        sizes="(min-width: 1280px) 100vw, 1250px"
        quality={85}
        className="object-cover"
      />
    </div>
  );
}

/** How many places the row under the search offers. */
const POPULAR_COUNT = 6;

/**
 * The home page's opener: one photo in a rounded frame, flush under the
 * nav (which has no line of its own on this page), with the headline over
 * it. The search pill (HeroSearchDock) is pulled up over the photo's lower
 * part, which is why the words sit above the middle. Under the pill, at the
 * foot of the photo, a row of popular places each opens its search.
 */
export default async function HeroSection() {
  const places = (await getPlaces()).slice(0, POPULAR_COUNT);
  return (
    <section className="bg-white px-2.5 sm:px-4" aria-label="Find a boat">
      <div className="relative isolate h-[540px] overflow-hidden rounded-[1.75rem] bg-[#4f8ecb] [container-type:size] sm:h-[640px] sm:rounded-[2.25rem] lg:h-[720px]">
        <HeroPhoto />
        {/* A touch of shade behind the words only; the photo stays bright. */}
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_50%_32%,rgba(6,40,84,0.18),transparent_62%)]"
        />

        {/* Bottom padding keeps the words clear of the search pulled up below. */}
        <div className="flex h-full flex-col items-center justify-center px-5 pb-[11rem] text-center text-white sm:pb-[13rem]">
          <h1 className="animate-fade-in-up max-w-4xl font-display text-[clamp(2.5rem,7vw,5.75rem)] leading-[1] font-black tracking-[-0.03em] text-balance [text-shadow:0_2px_24px_rgba(0,28,44,0.4),0_1px_3px_rgba(0,28,44,0.3)]">
            Your day on the water starts here.
          </h1>
          <p className="animate-fade-in-up mt-4 text-base font-medium text-white [animation-delay:150ms] [text-shadow:0_1px_10px_rgba(0,28,44,0.5)] sm:mt-5 sm:text-xl">
            Private yacht charters in Miami and beyond.
          </p>
        </div>

        {places.length > 0 ? (
          <nav
            aria-label="Popular places"
            className="hide-scrollbar animate-fade-in-up absolute inset-x-0 bottom-5 flex items-center gap-2 overflow-x-auto px-4 [animation-delay:550ms] sm:bottom-8 sm:justify-center"
          >
            <span className="shrink-0 pr-1 text-sm font-semibold text-white [text-shadow:0_1px_8px_rgba(0,28,44,0.55)]">
              Popular
            </span>
            {places.map((place) => (
              <Link
                key={place.label}
                href={place.href}
                className="shrink-0 rounded-full bg-white/90 px-4 py-2 text-sm font-semibold text-primary shadow-sm transition-colors hover:bg-white"
              >
                {place.label}
              </Link>
            ))}
          </nav>
        ) : null}
      </div>
    </section>
  );
}
