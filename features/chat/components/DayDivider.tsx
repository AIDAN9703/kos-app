/**
 * Between a thread's days: the day its next lines were posted ("Today",
 * "Wed, Nov 5"), centred, with no rules. `fresh` is "New" before the first
 * line that was unread when the thread opened, between two faint primary
 * rules (`data-new`: opening the thread scrolls to it).
 */
export function DayDivider({ children, fresh = false }: { children: string; fresh?: boolean }) {
  if (!fresh) {
    return <li className="text-center text-caption font-semibold text-foreground">{children}</li>;
  }
  return (
    <li data-new className="flex items-center gap-3 text-caption font-semibold text-primary-strong">
      <span aria-hidden className="h-px flex-1 bg-primary/30" />
      <span>{children}</span>
      <span aria-hidden className="h-px flex-1 bg-primary/30" />
    </li>
  );
}
