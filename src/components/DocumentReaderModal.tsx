import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { CaseDocument } from "../types";

interface DocumentReaderModalProps {
  document: CaseDocument;
  focusChunkId?: string | null;
  highlightQuote?: string | null;
  onClose: () => void;
}

function renderChunkWithOptionalQuote(text: string, quote?: string | null) {
  if (!quote) return text;
  const trimmed = quote.trim();
  if (!trimmed) return text;
  const idx = text.indexOf(trimmed);
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded-[2px] bg-highlight px-0.5 text-ink">
        {text.slice(idx, idx + trimmed.length)}
      </mark>
      {text.slice(idx + trimmed.length)}
    </>
  );
}

export function DocumentReaderModal({
  document,
  focusChunkId,
  highlightQuote,
  onClose,
}: DocumentReaderModalProps) {
  const chunkRefs = useRef<Map<string, HTMLElement>>(new Map());

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!focusChunkId) return;
    const timer = window.setTimeout(() => {
      const el = chunkRefs.current.get(focusChunkId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusChunkId]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="exhibit-reader-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-hairline bg-paper shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="font-mono text-[11.5px] text-ink-muted tabular-nums">
              {document.doc_id} · {document.exhibit_ref} · {document.type}
            </p>
            <h2
              id="exhibit-reader-title"
              className="mt-1 font-serif text-[22px] font-semibold leading-tight text-ink"
            >
              {document.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document viewer"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-subtle hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-navy"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="scroll-pane flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 border-b border-hairline pb-4 text-[13px] sm:grid-cols-2">
            <div>
              <dt className="text-[11.5px] text-ink-muted">Date</dt>
              <dd className="font-mono text-ink tabular-nums">{document.date}</dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-ink-muted">Author / Source</dt>
              <dd className="text-ink">{document.author}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[11.5px] text-ink-muted">Summary</dt>
              <dd className="leading-relaxed text-ink-secondary">
                {document.summary}
              </dd>
            </div>
          </dl>

          <div className="mt-5 space-y-5">
            {document.chunks.map((chunk) => {
              const isFocused = focusChunkId === chunk.chunk_id;
              return (
                <section
                  key={chunk.chunk_id}
                  ref={(el) => {
                    if (el) {
                      chunkRefs.current.set(chunk.chunk_id, el);
                    } else {
                      chunkRefs.current.delete(chunk.chunk_id);
                    }
                  }}
                  className={`rounded-md border px-4 py-3.5 transition-colors ${
                    isFocused
                      ? "border-navy bg-canvas"
                      : "border-hairline/70 bg-paper"
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2 font-mono text-[11px] text-ink-muted tabular-nums">
                    <span className="font-semibold text-navy">
                      {chunk.chunk_id}
                    </span>
                    <span>Section {chunk.section_index}</span>
                  </div>
                  <p className="max-w-prose font-serif text-[15.5px] leading-[1.72] text-ink">
                    {renderChunkWithOptionalQuote(
                      chunk.text,
                      isFocused ? highlightQuote : null
                    )}
                  </p>
                </section>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-hairline bg-canvas px-5 py-3 text-[12px] text-ink-muted sm:px-6">
          <span>Fictional exhibit · {document.chunk_count} indexed chunks</span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] rounded-md border border-hairline bg-paper px-4 py-1.5 font-medium text-ink hover:bg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-navy"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
