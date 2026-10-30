import Image from "next/image";
import Link from "next/link";
import { GLASS_HERO_SIZES, GlassHero } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/**
 * Owner account with no boats yet: what will be here, and the one next step.
 * `readOnly` (an admin's "Open as owner") says what will be here without the
 * steps: listing a boat is a write.
 */
export function NoBoatsYet({ readOnly = false }: { readOnly?: boolean }) {
  return (
    <GlassHero
      framed
      labelledBy="no-boats-h"
      photo={
        <Image
          src="/images/services/charter-management2.jpg"
          alt=""
          fill
          sizes={GLASS_HERO_SIZES}
          className="object-cover"
        />
      }
    >
      <div className="flex h-full max-w-xl flex-col justify-center gap-5 p-5">
        <div className="flex flex-col gap-2">
          <h2 id="no-boats-h" className="text-3xl font-semibold tracking-tight text-foreground">
            No boats yet
          </h2>
          <p className="text-[15px] leading-7 text-foreground/85">
            {readOnly
              ? "Once a boat is listed and the KOS team approves it, its charters, calendar and earnings show up here."
              : "List your boat in about 15 minutes. Once the KOS team approves it, its charters, calendar and earnings show up here."}
          </p>
        </div>
        {readOnly ? null : (
          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
            <Button asChild size="pill">
              <Link href="/list-your-boat/start">List your boat</Link>
            </Button>
            <Button asChild variant="glass" size="pill">
              <Link href="/services/charter-management">Have KOS manage it instead</Link>
            </Button>
          </div>
        )}
      </div>
    </GlassHero>
  );
}
