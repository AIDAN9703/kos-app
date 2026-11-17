/**
 * A titled block of a page (the boat page, the booking page), split from the
 * block above it by a hairline. The first block in its column has no line.
 */
export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-border py-8 first:border-t-0 first:pt-0">
      <h2 className="mb-5 text-heading font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}
