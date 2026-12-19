import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { CaseDocument } from "../types";
import {
  CsvLogTable,
  HighlightedText,
  isCsvLogChunk,
} from "./CsvLogTable";

interface DocumentReaderModalProps {
  document: CaseDocument;
  focusChunkId?: string | null;
  highlightQuote?: string | null;
  onClose: () => void;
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E1B4B]/40 p-2.5 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="exhibit-reader-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-hairline-strong bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-hairline px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="font-mono text-[12px] text-amber tabular-nums">
              {document.doc_id} · {document.exhibit_ref} · {document.type}
            </p>
            <h2
              id="exhibit-reader-title"
              className="mt-1 font-serif text-[22px] font-semibold leading-tight text-ink sm:text-[24px]"
            >
              {document.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document viewer"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-hairline bg-elevated text-ink-secondary hover:border-amber hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="scroll-pane flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 border-b border-hairline pb-4 text-[13.5px] sm:grid-cols-2">
            <div>
              <dt className="text-[11.5px] text-ink-muted">Date</dt>
              <dd className="mt-0.5 font-mono text-ink tabular-nums">
                {document.date}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-ink-muted">Source / Author</dt>
              <dd className="mt-0.5 text-ink">{document.author}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[11.5px] text-ink-muted">Summary</dt>
              <dd className="mt-0.5 leading-relaxed text-ink-secondary">
                {document.summary}
              </dd>
            </div>
          </dl>

          <div className="mt-5 space-y-5">
            {document.chunks.map((chunk) => {
              const isFocused = focusChunkId === chunk.chunk_id;
              const isCsv = isCsvLogChunk(document.type, chunk.text);
              const quoteSpans: Array<{ start: number; end: number }> = [];
              if (isFocused && highlightQuote) {
                const idx = chunk.text.indexOf(highlightQuote.trim());
                if (idx !== -1) {
                  quoteSpans.push({
                    start: idx,
                    end: idx + highlightQuote.trim().length,
                  });
                }
              }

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
                  className={`rounded-lg border p-4 transition-colors ${
                    isFocused
                      ? "border-amber bg-elevated"
                      : "border-hairline bg-canvas/60"
                  }`}
                >
                  <div className="mb-2.5 flex items-center justify-between gap-2 text-[11.5px] text-ink-muted tabular-nums">
                    <span className="font-mono font-semibold text-amber">
                      {chunk.chunk_id}
                    </span>
                    <span>Section {chunk.section_index}</span>
                  </div>

                  {isCsv ? (
                    <CsvLogTable text={chunk.text} spans={quoteSpans} />
                  ) : (
                    <p className="max-w-prose whitespace-pre-wrap break-words text-[15.5px] leading-[1.72] text-ink">
                      <HighlightedText text={chunk.text} spans={quoteSpans} />
                    </p>
                  )}
                </section>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-hairline bg-canvas px-4 py-3 text-[12px] text-ink-muted sm:px-6">
          <span>
            Fictional exhibit · {document.chunk_count}{" "}
            {document.chunk_count === 1 ? "chunk" : "chunks"} · Press Esc to close
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-md border border-hairline bg-elevated px-5 text-[13.5px] font-medium text-ink hover:border-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
