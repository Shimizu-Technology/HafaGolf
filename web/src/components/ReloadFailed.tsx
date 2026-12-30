/** The page has loaded before, so it stays usable. Only what changed since is missing. */
export function ReloadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
      This page couldn’t be refreshed, so it may be out of date. What you saved is saved.
      <button type="button" onClick={onRetry} className="min-h-[44px] rounded-lg px-3 font-semibold underline">Try again</button>
    </div>
  );
}
