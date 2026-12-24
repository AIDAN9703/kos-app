import { useEffect, useState } from "react";

/**
 * Puts the keyboard back on what opened a sheet, once it's gone. For one that's mounted open: the
 * sheet itself only knows a trigger drawn with it. Nothing happens when what opened it is gone too.
 */
export function useFocusBack(): void {
  const [opener] = useState(() =>
    typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)
  );
  useEffect(
    () => () => {
      // After the sheet has let go of the keyboard.
      setTimeout(() => opener?.isConnected && opener.focus());
    },
    [opener]
  );
}
