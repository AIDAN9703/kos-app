import { Skeleton } from "@/shared/components/ui/skeleton";

/** While a profile page loads: its title, then a block where its first card or section will be. */
export default function ProfileLoading() {
  return (
    <div className="space-y-12" aria-busy="true">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-9 w-64" />
      <div className="space-y-4">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-60 w-full rounded-card" />
      </div>
    </div>
  );
}
