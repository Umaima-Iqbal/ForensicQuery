import { useEffect } from "react";
import { Keyboard, X } from "lucide-react";

const SHORTCUTS = [
  { keys: ["Enter"], desc: "Send your question" },
  { keys: ["Shift", "Enter"], desc: "Insert a new line in the question box" },
  { keys: ["/"], desc: "Focus the question input" },
  { keys: ["↑"], desc: "Recall previous question (when input is empty)" },
  { keys: ["Esc"], desc: "Close any open panel, drawer, or modal" },
];

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E1B4B]/30 p-0 backdrop-blur-[2px] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-modal-title"
      onClick={onClose}
    >
      <div
        className="flex h-[100dvh] w-full max-w-md flex-col justify-between overflow-y-auto border-0 bg-surface p-5 shadow-2xl sm:block sm:h-auto sm:rounded-lg sm:border sm:border-hairline-strong"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-hairline pb-3">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-amber" aria-hidden="true" />
            <h2
              id="shortcuts-modal-title"
              className="font-serif text-[19px] font-semibold text-ink"
            >
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            className="flex h-11 w-11 items-center justify-center rounded-md border border-hairline bg-elevated text-ink-secondary hover:border-amber hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ul className="mt-4 divide-y divide-hairline/70">
          {SHORTCUTS.map((s) => (
            <li
              key={s.desc}
              className="flex items-center justify-between gap-3 py-3 text-[13.5px]"
            >
              <span className="text-ink-secondary">{s.desc}</span>
              <span className="flex shrink-0 items-center gap-1">
                {s.keys.map((k, i) => (
                  <span key={k} className="inline-flex items-center gap-1">
                    {i > 0 && (
                      <span className="text-[11px] text-ink-muted">+</span>
                    )}
                    <kbd className="rounded border border-hairline-strong bg-canvas px-2 py-0.5 font-mono text-[11.5px] font-semibold text-ink shadow-xs">
                      {k}
                    </kbd>
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>

        <div className="mt-4 flex justify-end border-t border-hairline pt-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-md border border-hairline bg-elevated px-5 text-[13px] font-semibold text-ink hover:border-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
