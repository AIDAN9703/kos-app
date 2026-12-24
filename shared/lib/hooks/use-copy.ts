"use client";

import { useEffect, useRef, useState } from "react";
import { useToast } from "@/shared/lib/hooks/use-toast";

/**
 * Copies text to the clipboard. `copied` stays true for two seconds, for the button to say so. A
 * browser that won't copy shows `refused`: how to get the text by hand.
 */
export function useCopy() {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(text: string, refused: { title: string; description: string }) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      toast(refused);
    }
  }

  return { copied, copy };
}
