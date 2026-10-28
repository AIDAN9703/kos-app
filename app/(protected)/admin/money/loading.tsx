import { GlassPage } from "@/shared/admin/components/glass";

/** Money's skeleton: the title row, then two group panels. */
export default function MoneyLoading() {
  return (
    <GlassPage compact>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <div className="h-8 w-28 flex-1 animate-pulse rounded-full bg-glass-inset sm:max-w-40" />
        <div className="h-10 w-full max-w-[34rem] animate-pulse rounded-full bg-glass-inset" />
      </div>
      <div className="flex flex-col gap-5">
        {[0, 1].map((i) => (
          <div key={i} className="glass-panel flex flex-col gap-3 p-6">
            <div className="h-5 w-40 animate-pulse rounded-full bg-glass-inset" />
            <div className="h-[72px] animate-pulse rounded-2xl bg-glass-inset" />
            <div className="h-[72px] animate-pulse rounded-2xl bg-glass-inset" />
          </div>
        ))}
      </div>
    </GlassPage>
  );
}
