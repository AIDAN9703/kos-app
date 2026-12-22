import { AccessLevels } from "@/features/team/components/TeamScreen";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { ADMIN_SETTINGS_AREA } from "@/shared/lib/constants/navigation-data";
import { GlassColumns, GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";

/** One row's shape while the members load: a name and email, then a chip. */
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
 * Workspace members loading: the settings rail, the title and the Access
 * levels panel (which needs no data, so it's the page's own) stay put while
 * the list loads, in the page's 7/5 columns. No placeholder for Invite
 * member: only a super admin has it, so it would vanish for everyone else.
 */
export default function WorkspaceMembersLoading() {
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_SETTINGS_AREA}>
        <GlassHeader title="Workspace members" />
        <GlassColumns split="7/5" sideLabel="Access levels" side={<AccessLevels />}>
          <GlassPanel title="Members">
            <ul className="-mx-5 divide-y divide-glass-border border-t border-glass-border">
              {[0, 1, 2].map((i) => (
                <RowSkeleton key={i} />
              ))}
            </ul>
          </GlassPanel>
        </GlassColumns>
      </SectionFrame>
    </GlassPage>
  );
}
