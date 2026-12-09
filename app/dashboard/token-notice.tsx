"use client";

import { useState } from "react";

const button =
  "rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 disabled:cursor-wait disabled:opacity-60";

/** A freshly created sync token, shown once with a copy button. Only its hash is stored. */
export function TokenNotice({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div role="status" className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
      <p className="font-medium text-amber-200">Copy this token now. It won&apos;t be shown again.</p>
      <p className="mt-1 text-amber-100/70">Only a hash is stored. If you lose it, rotate again.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <code className="break-all rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-100">{token}</code>
        <button
          type="button"
          className={button}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(token);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
