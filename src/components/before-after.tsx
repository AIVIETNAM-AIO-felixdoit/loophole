import type { RunView } from "@/lib/run-state";

/** Old and new wording for every accepted fix. The exports live in the closing panel. */
export function BeforeAfter({ view }: { view: RunView }) {
  const changed = view.currentText !== view.originalText;

  return (
    <section aria-labelledby="changes-title" className="bg-sheet px-5 py-6 sm:px-8">
      <h2 id="changes-title" className="text-lg font-semibold">
        Before and after
      </h2>
      {view.patches.length === 0 ? (
        <p className="mt-2 text-sm">
          {view.status === "running" ? "Fixes will appear here once they pass the replay." : "No fixes were accepted, so the policy is unchanged."}
        </p>
      ) : (
        <ol className="mt-3 space-y-5">
          {view.patches.map((patch, i) => (
            <li key={patch.exploitId} className="space-y-2">
              <h3 className="font-semibold">Change {i + 1}</h3>
              <div>
                <p className="text-sm font-semibold">Before</p>
                {patch.oldClause ? (
                  <p className="[overflow-wrap:anywhere]">
                    <del className="decoration-ink/70">{patch.oldClause}</del>
                  </p>
                ) : (
                  <p className="text-sm">Nothing. The new wording is added to the end of the policy.</p>
                )}
              </div>
              <div>
                <p className="text-sm font-semibold">After</p>
                <p className="bg-pink px-2 py-1 [overflow-wrap:anywhere]">
                  <ins className="no-underline">{patch.newClause}</ins>
                </p>
              </div>
              <p className="text-sm">{patch.rationale}</p>
            </li>
          ))}
        </ol>
      )}

      {changed && (
        <details className="mt-4">
          <summary className="cursor-pointer font-semibold underline underline-offset-2">Show the whole fixed policy</summary>
          <p className="mt-2 whitespace-pre-wrap border-l-4 border-pink pl-3 [overflow-wrap:anywhere]">{view.currentText}</p>
        </details>
      )}
    </section>
  );
}
