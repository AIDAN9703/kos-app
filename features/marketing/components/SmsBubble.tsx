/** A text as a phone shows it: the words that are sent, line by line. */
export function SmsBubble({ text }: { text: string }) {
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1.5 text-sm font-medium">Preview</figcaption>
      <p className="w-fit max-w-full rounded-2xl rounded-bl-md bg-white/10 px-4 py-3 text-sm leading-relaxed wrap-anywhere whitespace-pre-line">
        {text}
      </p>
    </figure>
  );
}
