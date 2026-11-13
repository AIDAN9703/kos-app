/** The search page while its first boats load: the filter bar, the heading and a grid of cards. */
export default function SearchSkeleton() {
  return (
    <div className="min-h-screen bg-white">
      <div className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="h-9 w-28 animate-pulse rounded-full bg-secondary" />
          <div className="h-9 w-28 animate-pulse rounded-full bg-secondary" />
        </div>
      </div>

      <div className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8">
        <div className="mb-6 space-y-2">
          <div className="h-8 w-2/3 max-w-lg animate-pulse rounded-lg bg-secondary" />
          <div className="h-4 w-40 animate-pulse rounded-lg bg-secondary" />
        </div>

        <div className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, index) => (
            <div key={index} className="space-y-3">
              <div className="aspect-[3/2] animate-pulse rounded-xl bg-secondary" />
              <div className="h-3 w-2/3 animate-pulse rounded bg-secondary" />
              <div className="h-4 w-full animate-pulse rounded bg-secondary" />
              <div className="h-4 w-1/3 animate-pulse rounded bg-secondary" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
