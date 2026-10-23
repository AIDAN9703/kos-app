"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Check, Loader2, Pencil, X } from "lucide-react";
import { Button } from "@/shared/components/ui/button";

/**
 * The trip page's edit mode (an adapted copy of the booking page's). "Edit
 * trip" turns the left column into forms: the trip's details and its price.
 * "Done" runs every registered save in order and closes edit mode only when
 * all of them went through; the breakdown on the right then shows the new
 * numbers, and the quote is sent from there.
 */
type EditSaver = () => Promise<{ ok: boolean }>;

const NONE: ReadonlySet<string> = new Set();

const EditContext = createContext<{
  editing: boolean;
  saving: boolean;
  setEditing: (editing: boolean) => void;
  cancel: () => void;
  registerSaver: (id: string, saver: EditSaver) => () => void;
  /**
   * Trip boats whose length the details form changed: the price form
   * reprices those on the rate (the details save never reprices).
   */
  resized: ReadonlySet<string>;
  markResized: (tripBoatId: string, changed: boolean) => void;
}>({
  editing: false,
  saving: false,
  setEditing: () => {},
  cancel: () => {},
  registerSaver: () => () => {},
  resized: NONE,
  markResized: () => {},
});

export function TripEditModeProvider({ children }: { children: ReactNode }) {
  const [editing, setEditingState] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resized, setResized] = useState<ReadonlySet<string>>(NONE);
  const savers = useRef(new Map<string, EditSaver>());

  const markResized = useCallback((tripBoatId: string, changed: boolean) => {
    setResized((all) => {
      if (all.has(tripBoatId) === changed) return all;
      const next = new Set(all);
      if (changed) next.add(tripBoatId);
      else next.delete(tripBoatId);
      return next;
    });
  }, []);

  const registerSaver = useCallback((id: string, saver: EditSaver) => {
    savers.current.set(id, saver);
    return () => {
      savers.current.delete(id);
    };
  }, []);

  const setEditing = (next: boolean) => {
    if (next || !editing) {
      setEditingState(next);
      setResized(NONE);
      return;
    }
    void (async () => {
      setSaving(true);
      try {
        for (const saver of savers.current.values()) {
          if (!(await saver()).ok) return; // the form already said why
        }
        setEditingState(false);
        setResized(NONE);
      } finally {
        setSaving(false);
      }
    })();
  };

  return (
    <EditContext.Provider
      value={{
        editing,
        saving,
        setEditing,
        cancel: () => {
          setEditingState(false);
          setResized(NONE);
        },
        registerSaver,
        resized,
        markResized,
      }}
    >
      {children}
    </EditContext.Provider>
  );
}

export function useTripEditMode() {
  return useContext(EditContext);
}

/** The header's Edit trip / Done, with Cancel while editing. */
export function TripEditButton({ disabled }: { disabled?: boolean }) {
  const { editing, saving, setEditing, cancel } = useTripEditMode();
  if (!editing) {
    return (
      <Button
        variant="glass"
        size="sm"
        className="h-9 shrink-0 gap-1.5 border-0 px-4"
        onClick={() => setEditing(true)}
        disabled={disabled}
      >
        <Pencil className="size-3.5" />
        Edit trip
      </Button>
    );
  }
  return (
    <>
      <Button
        variant="glass"
        size="sm"
        className="h-9 shrink-0 gap-1.5 border-0 px-4"
        onClick={cancel}
        disabled={saving}
      >
        <X className="size-3.5" />
        Cancel
      </Button>
      <Button
        size="sm"
        className="h-9 shrink-0 gap-1.5 rounded-full px-4"
        onClick={() => setEditing(false)}
        disabled={saving}
      >
        {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
        {saving ? "Saving…" : "Done"}
      </Button>
    </>
  );
}
