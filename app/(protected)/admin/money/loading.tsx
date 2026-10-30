import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";

const bar = "animate-pulse rounded-full bg-glass-inset";

/** Money's skeleton: the title row with its tabs, then two group panels of rows. */
export default function MoneyLoading() {
  return (
    <GlassPage>
      <div className="mb-5 flex flex-wrap items-center gap-4">
        <div className={`${bar} h-8 w-28 flex-1 sm:max-w-40`} />
        <div className={`${bar} h-10 w-full max-w-[34rem]`} />
      </div>
      <div aria-busy className="flex flex-col gap-5">
        {[0, 1].map((i) => (
          <GlassPanel key={i} flush>
            {/* Where the title row is: GlassPanel's flush title padding. */}
            <div className="px-5 pt-5 pb-4">
              <div className={`${bar} h-5 w-40`} />
            </div>
            <div className="divide-y divide-glass-border border-t border-glass-border">
              {[0, 1].map((j) => (
                <div key={j} className="flex items-center gap-4 px-5 py-4">
                  <div className={`${bar} h-4 w-48`} />
                  <div className={`${bar} ml-auto h-4 w-20`} />
                </div>
              ))}
            </div>
          </GlassPanel>
        ))}
      </div>
    </GlassPage>
  );
}
