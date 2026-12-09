// Placeholder for HQ pages that are not built yet. The page that renders it
// still calls requireDashboardUser() first.
export function ComingSoon({ title, step, note }: { title: string; step: number; note: string }) {
  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
      <section className="mt-4 rounded-md border border-zinc-800 p-4">
        <p className="text-sm text-zinc-300">Coming soon</p>
        <p className="mt-1 text-xs text-zinc-500">
          {note} Planned for step <span className="tabular-nums">{step}</span>.
        </p>
      </section>
    </main>
  );
}
