import Link from "next/link";

const LINKS = [
  { label: "Help Center", href: "/faq" },
  { label: "Contact", href: "/contact" },
  { label: "Terms", href: "/terms-of-service" },
  { label: "Privacy", href: "/privacy" },
];

const linkClass =
  "inline-flex min-h-11 items-center transition-colors duration-150 hover:text-foreground sm:min-h-0";

/** The account area's slim footer: one line of help and legal links, not the marketing footer. */
export function ProfileFooter() {
  return (
    <footer className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-border py-6 text-meta text-muted-foreground">
      <span>KOS Yachts</span>
      {LINKS.map((link) => (
        <Link key={link.href} href={link.href} className={linkClass}>
          {link.label}
        </Link>
      ))}
      <a href="tel:+13055218877" className={linkClass}>
        (305) 521-8877
      </a>
    </footer>
  );
}
