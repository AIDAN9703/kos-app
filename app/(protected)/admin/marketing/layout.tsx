import type { ReactNode } from "react";

/**
 * Every page under /admin/marketing in the Marketing look (docs/UI-GUIDE.md,
 * Themes): data-marketing-theme switches globals.css to its solid panels,
 * steel buttons and richer gold, dialogs, sheets, menus and toasts included.
 * `contents` keeps the wrapper out of the layout, so a list page still fills
 * the screen. The section rail stays in each page (SectionFrame).
 */
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div data-marketing-theme className="contents">
      {children}
    </div>
  );
}
