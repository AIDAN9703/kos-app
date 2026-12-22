"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { NewOwnerDialog } from "@/features/owner-accounts/components/admin/NewOwnerButton";
import { CommandBar, type CommandBarPortal } from "./CommandBar";

interface CommandBarApi {
  /** Opens search (also ⌘K or Ctrl+K). */
  openSearch: () => void;
  /** Opens the New owner sheet (the + menu and search both start it). */
  openNewOwner: () => void;
}

const CommandBarContext = createContext<CommandBarApi | null>(null);

/** The admin's search and the New owner sheet, for the top bar's controls. */
export function useCommandBar(): CommandBarApi {
  const api = useContext(CommandBarContext);
  if (!api) throw new Error("useCommandBar needs the CommandBarProvider (the admin layout).");
  return api;
}

/**
 * Wraps the admin area: the search dialog, its shortcut, and the one New
 * owner sheet. A new owner opens on their page in the Directory. The broker portal
 * wraps its pages too (portal="broker"): its own search, and no New owner.
 */
export function CommandBarProvider({
  portal = "admin",
  showsClients = false,
  children,
}: {
  portal?: CommandBarPortal;
  /** A broker who adds clients: search goes to their Clients too. */
  showsClients?: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const [searchOpen, setSearchOpen] = useState(false);
  const [newOwnerOpen, setNewOwnerOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        setSearchOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const openSearch = useCallback(() => setSearchOpen(true), []);
  const openNewOwner = useCallback(() => {
    setSearchOpen(false);
    setNewOwnerOpen(true);
  }, []);
  const api = useMemo(() => ({ openSearch, openNewOwner }), [openSearch, openNewOwner]);

  return (
    <CommandBarContext.Provider value={api}>
      {children}
      <CommandBar
        portal={portal}
        showsClients={showsClients}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        onNewOwner={openNewOwner}
      />
      {portal === "admin" ? (
        <NewOwnerDialog
          open={newOwnerOpen}
          onOpenChange={setNewOwnerOpen}
          onCreated={(owner) => router.push(`/admin/directory/owners/${owner.id}`)}
        />
      ) : null}
    </CommandBarContext.Provider>
  );
}
