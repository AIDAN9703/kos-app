import Image from "next/image";
import Link from "next/link";

/** The booking page's slim header: the way home, and help. */
export function BookingNavbar() {
  return (
    <header className="border-b border-border">
      <div className="mx-auto flex h-16 max-w-[1120px] items-center justify-between px-4 md:px-8">
        <Link
          href="/"
          aria-label="KOS Yachts home"
          className="rounded-full transition-opacity hover:opacity-80"
        >
          <Image src="/icons/transparent-logo.png" alt="" width={40} height={40} />
        </Link>
        <Link
          href="/faq#contact"
          className="text-meta font-semibold text-foreground underline-offset-4 hover:underline"
        >
          Help
        </Link>
      </div>
    </header>
  );
}
