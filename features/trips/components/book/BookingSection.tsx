/** A titled block of the booking page, split from the one above by a hairline. */
export function BookingSection({
  title,
  action,
  children,
}: {
  title: string;
  /** Sits across from the title: a link to change what the block shows. */
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t border-border py-8">
      <div className="mb-5 flex items-baseline justify-between gap-4">
        <h2 className="text-heading font-semibold text-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
