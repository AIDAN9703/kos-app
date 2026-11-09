/** While a profile page loads: two soft blocks where its cards will be, inside the frame. */
export default function ProfileLoading() {
  return (
    <div className="space-y-5" aria-busy="true">
      <span className="sr-only">Loading</span>
      <div className="h-48 animate-pulse rounded-2xl bg-white/70" />
      <div className="h-32 animate-pulse rounded-2xl bg-white/70" />
    </div>
  );
}
