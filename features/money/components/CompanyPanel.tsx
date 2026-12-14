import { GlassPanel } from "@/shared/admin/components/glass";
import { formatCents, signedCents } from "@/shared/money/cents";
import { companyCategoryWords } from "../domain/company-words";
import type { FinancialsVM } from "../money.types";
import { CompanyEntrySheet } from "./CompanyEntrySheet";
import { FigureRows } from "./MoneyRow";

/**
 * Financials' Company block (a super admin's): KOS net from the trips above,
 * plus other income, less overhead, is the company's take, each a line per
 * category. Add, the tab's one gold button, enters either kind. The
 * Dashboard's company take opens it (#company).
 */
export function CompanyPanel({
  company,
  kosNetCents,
}: {
  company: NonNullable<FinancialsVM["company"]>;
  kosNetCents: number;
}) {
  return (
    <GlassPanel
      id="company"
      flush
      title="Company"
      aside={company.canManage ? <CompanyEntrySheet /> : null}
    >
      <FigureRows
        rows={[
          { label: "KOS net", value: formatCents(kosNetCents), strong: true },
          ...company.income.map((l) => ({
            label: companyCategoryWords(l.kind, l.category),
            value: formatCents(l.cents),
          })),
          ...company.overhead.map((l) => ({
            label: companyCategoryWords(l.kind, l.category),
            value: signedCents(-l.cents),
          })),
          { label: "Company take", value: formatCents(company.takeCents), strong: true },
        ]}
      />
    </GlassPanel>
  );
}
