import Image from "next/image";
import Link from "next/link";
import { GLASS_HERO_SIZES, GlassHero } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";

/** Owner account with no boats yet: what will be here, and the one next step. */
export function NoBoatsYet() {
  return (
    <GlassHero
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
      <div className="max-w-xl p-6 md:p-12">
        <h2 id="no-boats-h" className="text-3xl font-semibold tracking-tight text-foreground">
          No boats yet
        </h2>
        <p className="mt-3 text-[15px] leading-7 text-foreground/85">
          List your boat in about 15 minutes. Once the KOS team approves it, its charters, calendar
          and earnings show up here.
        </p>
        <div className="mt-8 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
          <Button asChild className="h-11 rounded-full px-6 font-semibold">
            <Link href="/list-your-boat/start">List your boat</Link>
          </Button>
          <Button asChild variant="glass" className="h-11 border-0 px-6">
            <Link href="/services/charter-management">Have KOS manage it instead</Link>
          </Button>
        </div>
      </div>
    </GlassHero>
  );
}
