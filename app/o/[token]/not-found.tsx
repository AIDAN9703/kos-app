import { Phone } from "lucide-react";
import { KOS_CONTACT_PHONE } from "@/features/messaging/templates/draft";
import { GlassPage, GlassPanel } from "@/shared/admin/components/glass";

/** A bad, old or replaced answer link (PORTALS 9.11): say so plainly, with KOS's phone. */
export default function AnswerLinkNotFound() {
  return (
    <GlassPage compact>
      <GlassPanel className="mx-auto w-full max-w-md">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">This link doesn&apos;t work.</h1>
        <p className="text-sm text-muted-foreground">
          It may be from an older request, or the charter changed since. The newest text or email has the
          link that works.
        </p>
        <a
          href={`tel:${KOS_CONTACT_PHONE.replace(/[^\d+]/g, "")}`}
          className="flex h-12 items-center justify-center gap-2 rounded-full border border-glass-border bg-glass-strong px-6 text-sm font-semibold text-foreground transition-[filter] hover:brightness-125"
        >
          <Phone aria-hidden className="size-4" />
          Call KOS · {KOS_CONTACT_PHONE}
        </a>
      </GlassPanel>
    </GlassPage>
  );
}
