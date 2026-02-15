import { useState } from "react";

export default function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // ignore
    }
  }

  return (
    <button
      onClick={onCopy}
      className="rounded-lg px-3 py-2 text-sm bg-slate-800 hover:bg-slate-700 border border-slate-700 transition"
      type="button"
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
