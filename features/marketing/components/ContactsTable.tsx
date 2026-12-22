"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createColumnHelper } from "@tanstack/react-table";
import { MoreHorizontal, UserX } from "lucide-react";
import type { MarketingContactRow } from "@/features/marketing/marketing.types";
import { listLabel } from "@/features/marketing/domain/lists";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { useAdminCan } from "@/shared/admin/components/AdminAccess";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { mayAny } from "@/shared/lib/constants/navigation-data";
import { cn, formatDate } from "@/shared/lib/utils/general-utils";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { unsubscribeContact } from "@/features/marketing/marketing.actions";

const columnHelper = createColumnHelper<MarketingContactRow>();

const CHIP =
  "inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset ring-glass-border";

function Status({ contact }: { contact: MarketingContactRow }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {contact.status === "SUBSCRIBED" ? (
        <span className={cn(CHIP, "bg-glass-inset text-foreground/85")}>Subscribed</span>
      ) : (
        <span className={cn(CHIP, "text-muted-foreground")}>Unsubscribed</span>
      )}
      {!contact.synced && <span className="text-xs text-muted-foreground">Waiting to sync</span>}
    </div>
  );
}

/**
 * When and how they agreed (rule 14.2), in a line: "Oct 22, 2026 · Signed the
 * waiver". For someone who unsubscribed since, when they did.
 */
function consentLine(c: MarketingContactRow): string {
  if (c.status === "UNSUBSCRIBED") {
    return c.unsubscribedAt ? `Unsubscribed ${formatDate(c.unsubscribedAt)}` : "—";
  }
  if (!c.consentAt) return "—";
  const how = c.consentHow
    ?.replace(/^import:[^:]*:\s*/, "")
    .replace(/^legacy:/, "From the old list: ");
  return [formatDate(c.consentAt), how].filter(Boolean).join(" · ");
}

/**
 * The marketing list: customers who agreed, or unsubscribed. A row opens the
 * person in the Directory, for a viewer whose role opens person pages;
 * Marketing's rows don't open (that page isn't theirs). Unsubscribing
 * someone here (they asked) is recorded as the team's, and reaches Resend
 * with the next sync. On a phone only Email and Status show.
 *
 * The ⋯ column stays until the person page's Marketing email row can
 * unsubscribe; then Unsubscribe moves there and the column goes.
 */
export function ContactsTable({ contacts }: { contacts: MarketingContactRow[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const opensPerson = mayAny(useAdminCan(), ADMIN_PAGE_ACCESS.person);

  const columns = useMemo(
    () => [
      columnHelper.accessor("email", {
        header: "Email",
        cell: (info) => (
          <CopyableText
            value={info.getValue()}
            label="email"
            className="-ml-0.5 max-w-[10rem] text-sm text-foreground sm:max-w-[20rem]"
          />
        ),
      }),
      columnHelper.accessor("name", {
        header: "Name",
        meta: { headerClassName: "hidden md:table-cell", cellClassName: "hidden md:table-cell" },
        cell: (info) => (
          <span className="block max-w-[14rem] truncate text-sm text-muted-foreground">
            {info.getValue() || "—"}
          </span>
        ),
      }),
      columnHelper.accessor("source", {
        header: "List",
        meta: { headerClassName: "hidden md:table-cell", cellClassName: "hidden md:table-cell" },
        cell: (info) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {listLabel(info.getValue())}
          </span>
        ),
      }),
      columnHelper.accessor("status", {
        header: "Status",
        cell: ({ row }) => <Status contact={row.original} />,
      }),
      columnHelper.display({
        id: "consent",
        header: "Consent",
        meta: { headerClassName: "hidden lg:table-cell", cellClassName: "hidden lg:table-cell" },
        cell: ({ row }) => (
          <span
            className="block max-w-[22rem] truncate text-sm text-muted-foreground"
            title={row.original.consentHow ?? undefined}
          >
            {consentLine(row.original)}
          </span>
        ),
      }),
      columnHelper.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) =>
          row.original.status === "SUBSCRIBED" ? (
            // The row may open the customer; clicks in here (and in the menu's portal) stay here.
            <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-9 rounded-full"
                    aria-label={`Actions for ${row.original.email}`}
                    disabled={busyId === row.original.customerId}
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    className="text-destructive"
                    onSelect={async () => {
                      setBusyId(row.original.customerId);
                      const result = await unsubscribeContact(row.original.customerId);
                      setBusyId(null);
                      toast(
                        result.success
                          ? { title: `${row.original.email} unsubscribed` }
                          : {
                              title: "That didn't work",
                              description: result.error,
                              variant: "destructive",
                            }
                      );
                      router.refresh();
                    }}
                  >
                    <UserX className="size-4" />
                    Unsubscribe
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ) : null,
      }),
    ],
    [busyId, router, toast]
  );

  return (
    <AdminDataTable
      data={contacts}
      columns={columns}
      onRowClick={opensPerson ? (c) => router.push(`/admin/directory/${c.customerId}`) : undefined}
      emptyTitle="No contacts match"
      emptyDescription="People join the list when they agree to marketing email, or when you import a list they agreed to."
    />
  );
}
