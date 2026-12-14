import type { COMPANY_CATEGORIES, CompanyCategory, CompanyEntryKind } from "@/shared/domain/values";

/** Other income and overhead in words. One per value, so the compiler catches a new one. Pure. */

export const COMPANY_KIND_WORDS: Record<CompanyEntryKind, string> = {
  INCOME: "Other income",
  EXPENSE: "Overhead",
};

const CATEGORY_WORDS: {
  [K in CompanyEntryKind]: Record<(typeof COMPANY_CATEGORIES)[K][number], string>;
} = {
  INCOME: {
    YACHT_MANAGEMENT: "Yacht management",
    MERCHANDISE: "Merchandise",
    OTHER: "Other income",
  },
  EXPENSE: {
    PAYROLL: "Payroll",
    RENT: "Rent",
    SOFTWARE: "Software",
    MARKETING: "Marketing",
    INSURANCE: "Insurance",
    PROFESSIONAL: "Accounting and legal",
    OTHER: "Other overhead",
  },
};

/** "Rent"; OTHER reads by its kind ("Other income", "Other overhead"). */
export function companyCategoryWords(kind: CompanyEntryKind, category: CompanyCategory): string {
  return (CATEGORY_WORDS[kind] as Record<CompanyCategory, string>)[category];
}
