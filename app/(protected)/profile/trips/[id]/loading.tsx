/** The trip page while it loads: the navy photo header, then two cards. */
export default function TripLoading() {
  return (
    <div aria-busy="true" aria-label="Loading your trip" className="flex flex-col gap-5 pb-12">
      <div className="h-56 animate-pulse rounded-2xl bg-primary sm:h-72 lg:h-[340px]" />
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8">
        <div className="h-64 animate-pulse rounded-2xl bg-white/70" />
        <div className="h-64 animate-pulse rounded-2xl bg-white/70" />
      </div>
    </div>
  );
}
