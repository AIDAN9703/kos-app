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
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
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
import { isStandInName } from "@/shared/domain/contact";
import { mayAny } from "@/shared/lib/constants/navigation-data";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { initials } from "@/shared/lib/utils/people-display";
import { unsubscribeContact } from "@/features/marketing/marketing.actions";
import { consentHowWords, dateAdded, teamDay } from "./screen-words";

const columnHelper = createColumnHelper<MarketingContactRow>();

/** A column a phone leaves out, one width whatever its rows hold, so nothing moves between views. */
const column = (width: string) => ({
  headerClassName: cn("hidden md:table-cell", width),
  cellClassName: "hidden md:table-cell",
});

/**
 * The email a click copies, under the name; alone when KOS has only a stand-in for one ("robin",
 * "Guest"). On a phone it has a thumb's height, and someone who unsubscribed has the tag under it.
 */
function Contact({ contact }: { contact: MarketingContactRow }) {
  const { name, email } = contact;
  const known = !isStandInName(name, email);
  return (
    <div className="flex items-center gap-3">
      <Avatar size="sm" className="max-sm:hidden">
        <AvatarFallback>{initials(known ? name : email)}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col items-start">
        {known ? (
          <span className="block max-w-full truncate text-sm font-medium text-foreground">
            {name}
          </span>
        ) : null}
        <CopyableText
          value={email}
          label="email"
          className={cn(
            "-ml-0.5 max-md:-my-2 max-md:py-2",
            !known && "text-sm font-medium text-foreground"
          )}
        />
        {contact.status === "SUBSCRIBED" ? null : (
          <div className="mt-2 md:hidden">
            <Status contact={contact} />
          </div>
        )}
      </div>
    </div>
  );
}

/** Subscribed or not, as a tag; the day someone unsubscribed beside it, or under it in a narrow column. */
function Status({ contact }: { contact: MarketingContactRow }) {
  if (contact.status === "SUBSCRIBED") return <Badge tone="success">Subscribed</Badge>;
  return (
    <span className="flex items-center gap-2.5 md:max-xl:flex-col md:max-xl:items-start md:max-xl:gap-1">
      <Badge tone="neutral">Unsubscribed</Badge>
      {contact.unsubscribedAt ? (
        <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
          {teamDay(contact.unsubscribedAt)}
        </span>
      ) : null}
    </span>
  );
}

/**
 * The mailing list, laid out as the Directory: who gets marketing email, and
 * who asked to stop. A row opens the person in the Directory, for a viewer
 * whose role opens person pages; Marketing's rows don't open (that page isn't
 * theirs), so Unsubscribe is here too, in the row's ⋯. It asks first, since
 * the team can't undo it (only the person can sign up again), is recorded as
 * the team's, and reaches Resend with the next sync. On a phone Contact has
 * the row to itself. `filtered`: a search, view or list is set, so an empty
 * table says no contacts match rather than that the list is empty.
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
  // The contact being asked about stays while the dialog closes, so its words don't jump.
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
            title: "Contact not unsubscribed",
            description: result?.error ?? "Couldn't reach the server. Try again.",
            variant: "destructive",
          }
    );
    router.refresh();
  }

  const columns = useMemo(
    () => [
      columnHelper.accessor("email", {
        header: "Contact",
        // max-w-0: it takes the width the other columns leave, and what doesn't fit is cut.
        meta: { cellClassName: "max-w-0" },
        cell: ({ row }) => <Contact contact={row.original} />,
      }),
      columnHelper.accessor("source", {
        header: "List",
        meta: column("w-40 xl:w-52"),
        cell: (info) => (
          <span className="line-clamp-2 text-sm text-muted-foreground">
            {listLabel(info.getValue())}
          </span>
        ),
      }),
      columnHelper.accessor("status", {
        header: "Status",
        meta: column("w-32 xl:w-60"),
        cell: ({ row }) => <Status contact={row.original} />,
      }),
      columnHelper.display({
        id: "added",
        header: "Date added",
        meta: column("w-36 xl:w-48"),
        cell: ({ row }) => {
          const how = consentHowWords(row.original.consentHow);
          return (
            <span className="block text-sm tabular-nums text-muted-foreground">
              <span className="block whitespace-nowrap">{dateAdded(row.original)}</span>
              {how ? <span className="line-clamp-2 text-xs">{how}</span> : null}
            </span>
          );
        },
      }),
      columnHelper.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        meta: { headerClassName: "w-17" },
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
        emptyTitle={filtered ? "No contacts match" : "No contacts yet"}
        emptyDescription={
          filtered
            ? "Try a different search or filter."
            : "Customers are added when they book, sign up or submit a form. Add contacts to import an existing list."
        }
      />

      {/* Outside the table, so a click in the dialog never reaches a row. */}
      <Dialog open={asking?.open ?? false} onOpenChange={(o) => !busy && !o && close()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="break-words">Unsubscribe {asking?.contact.email}?</DialogTitle>
            <DialogDescription>
              This contact will stop receiving marketing email. Trip emails aren&apos;t affected.
              This can&apos;t be undone: only the contact can resubscribe.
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
