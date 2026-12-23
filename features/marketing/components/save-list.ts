import { contactsFileName } from "@/features/marketing/lib/contact-export";

/** The file name the server gave (Content-Disposition), else today's. */
function fileNameOf(response: Response): string {
  const named = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "");
  return named?.[1] ?? contactsFileName(new Date());
}

/** Hands the browser a file to save, as a link to it would. */
function save(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Long enough for the browser to start the download.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Fetches the Mailing list's file and saves it. A refusal ("Exports are
 * limited to 15,000 contacts…") or an expired session comes back in words
 * rather than being saved as a file.
 */
export async function saveList(
  href: string
): Promise<{ ok: true; contacts: number } | { ok: false; error: string }> {
  try {
    const response = await fetch(href, { cache: "no-store", redirect: "manual" });
    if (response.type === "opaqueredirect") {
      return { ok: false, error: "Your session has expired. Reload the page to sign in." };
    }
    if (!response.ok) {
      const said = (await response.text().catch(() => "")).trim();
      return {
        ok: false,
        error: said && said.length < 300 ? said : "Something went wrong. Try again.",
      };
    }
    save(await response.blob(), fileNameOf(response));
    return { ok: true, contacts: Number(response.headers.get("x-people-count") ?? 0) };
  } catch {
    return { ok: false, error: "Couldn't reach the server. Try again." };
  }
}
