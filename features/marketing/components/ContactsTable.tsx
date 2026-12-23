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
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { mayAny } from "@/shared/lib/constants/navigation-data";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { unsubscribeContact } from "@/features/marketing/marketing.actions";
import { sinceLine } from "./screen-words";

const columnHelper = createColumnHelper<MarketingContactRow>();

/** Subscribed or not, as a tag in the Marketing area's chip style (campaign-status.tsx). */
function Status({ contact }: { contact: MarketingContactRow }) {
  return contact.status === "SUBSCRIBED" ? (
    <Badge tone="success">Subscribed</Badge>
  ) : (
    <Badge tone="neutral">Unsubscribed</Badge>
  );
}

/**
 * The mailing list: who gets marketing email, and who asked to stop. A row
 * opens the person in the Directory, for a viewer whose role opens person
 * pages; Marketing's rows don't open (that page isn't theirs), so
 * Unsubscribe is here too, in the row's ⋯. It asks first, since the team
 * can't undo it (only the person can sign up again), is recorded as the
 * team's, and reaches Resend with the next sync. On a phone only Email and
 * Status show. `filtered`: a search, view or list is set, so an empty table
 * says nobody matches rather than that the list is empty.
 */
export function ContactsTable({
  contacts,
  filtered,
}: {
  contacts: MarketingContactRow[];
  filtered: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  // The person being asked about stays while the dialog closes, so its words don't jump.
  const [asking, setAsking] = useState<{ contact: MarketingContactRow; open: boolean } | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const close = () => setAsking((a) => (a ? { ...a, open: false } : a));
  const opensPerson = mayAny(useAdminCan(), ADMIN_PAGE_ACCESS.person);

  async function unsubscribe(contact: MarketingContactRow) {
    setBusy(true);
    const result = await unsubscribeContact(contact.customerId).catch(() => null);
    setBusy(false);
    close();
    toast(
      result?.success
        ? { title: `${contact.email} unsubscribed` }
        : {
            title: "That didn't work",
            description: result?.error ?? "Couldn't reach the server. Try again.",
            variant: "destructive",
          }
    );
    router.refresh();
  }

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
        id: "since",
        header: "Since",
        meta: { headerClassName: "hidden lg:table-cell", cellClassName: "hidden lg:table-cell" },
        cell: ({ row }) => (
          <span className="block max-w-[22rem] truncate text-sm text-muted-foreground">
            {sinceLine(row.original)}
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
                    size="icon-round"
                    aria-label={`Actions for ${row.original.email}`}
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onSelect={() => setAsking({ contact: row.original, open: true })}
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
    []
  );

  return (
    <>
      <AdminDataTable
        data={contacts}
        columns={columns}
        onRowClick={
          opensPerson ? (c) => router.push(`/admin/directory/${c.customerId}`) : undefined
        }
        emptyTitle={filtered ? "Nobody matches" : "Nobody's on the mailing list yet"}
        emptyDescription={
          filtered
            ? "Try a different search or list."
            : "Everyone who gives KOS their email joins it. Add people to put a list of your own on it."
        }
      />

      {/* Outside the table, so a click in the dialog never reaches a row. */}
      <Dialog open={asking?.open ?? false} onOpenChange={(o) => !busy && !o && close()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="break-words">Unsubscribe {asking?.contact.email}?</DialogTitle>
            <DialogDescription>
              They stop getting offers and news by email. Emails about their trips still come. You
              can&apos;t undo this: only they can sign up again.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="glass" size="pill" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="pill"
              disabled={busy || !asking}
              onClick={() => asking && void unsubscribe(asking.contact)}
            >
              {busy ? "Unsubscribing…" : "Unsubscribe"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
