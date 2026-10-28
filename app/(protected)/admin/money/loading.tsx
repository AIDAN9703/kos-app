import { GlassPage } from "@/shared/admin/components/glass";

/** Money's skeleton: the title row, then two group panels of rows. */
export default function MoneyLoading() {
  return (
    <GlassPage compact>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <div className="h-8 w-28 flex-1 animate-pulse rounded-full bg-glass-inset sm:max-w-40" />
        <div className="h-10 w-full max-w-[34rem] animate-pulse rounded-full bg-glass-inset" />
      </div>
      <div className="flex flex-col gap-5">
        {[0, 1].map((i) => (
          <div key={i} className="glass-panel flex flex-col gap-4 p-5">
            <div className="h-5 w-40 animate-pulse rounded-full bg-glass-inset" />
            <div className="-mx-5 divide-y divide-glass-border border-y border-glass-border">
              {[0, 1].map((j) => (
                <div key={j} className="flex items-center gap-4 px-5 py-4">
                  <div className="h-4 w-48 animate-pulse rounded-full bg-glass-inset" />
                  <div className="ml-auto h-4 w-20 animate-pulse rounded-full bg-glass-inset" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </GlassPage>
  );
}
