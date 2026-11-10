import { Skeleton } from "@/shared/components/ui/skeleton";

/** The trip page while it loads: the photo, the title, then the main column beside the price card. */
export default function TripLoading() {
  return (
    <div aria-busy="true" aria-label="Loading your trip">
      <Skeleton className="h-5 w-24" />
      <Skeleton className="mt-6 aspect-[16/9] w-full rounded-card sm:aspect-[21/9]" />
      <Skeleton className="mt-6 h-9 w-2/3 max-w-md" />
      <Skeleton className="mt-2 h-5 w-56" />
      <div className="mt-10 flex flex-col gap-8 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-16">
        <div className="space-y-3">
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-4/5" />
        </div>
        <Skeleton className="h-80 rounded-card" />
      </div>
    </div>
  );
}
