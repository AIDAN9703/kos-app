import { SettingsFrame } from "@/features/settings/components/SettingsFrame";
import { GlassColumns, GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";

/** One row's shape while the team loads: a name and email, then a chip. */
function RowSkeleton() {
  return (
    <li className="flex items-center gap-3 px-5 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="h-4 w-40 max-w-full animate-pulse rounded-full bg-glass-inset" />
        <div className="h-3 w-56 max-w-full animate-pulse rounded-full bg-glass-inset" />
      </div>
      <div className="h-6 w-20 animate-pulse rounded-full bg-glass-inset" />
    </li>
  );
}

/**
 * Team loading: the settings rail and the Team title stay put while the
 * list loads. No placeholder for Invite: only a super admin has it, so it
 * would vanish for everyone else.
 */
export default function TeamLoading() {
  return (
    <GlassPage>
      <SettingsFrame>
        <GlassHeader title="Team" />
        <GlassColumns
          sideLabel="Access levels"
          side={
            <GlassPanel title="Access levels">
              <div className="flex flex-col gap-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex flex-col gap-1.5">
                    <div className="h-4 w-28 animate-pulse rounded-full bg-glass-inset" />
                    <div className="h-3 w-full animate-pulse rounded-full bg-glass-inset" />
                  </div>
                ))}
              </div>
            </GlassPanel>
          }
        >
          <GlassPanel title="On the team">
            <ul className="-mx-5 divide-y divide-glass-border border-t border-glass-border">
              {[0, 1, 2].map((i) => (
                <RowSkeleton key={i} />
              ))}
            </ul>
          </GlassPanel>
        </GlassColumns>
      </SettingsFrame>
    </GlassPage>
  );
}
