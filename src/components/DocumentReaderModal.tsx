import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { CaseDocument } from "../types";
import {
  CsvLogTable,
  HighlightedText,
  findEntitySpans,
  findFlexibleQuoteSpan,
  isCsvLogChunk,
} from "./CsvLogTable";

interface DocumentReaderPaneProps {
  document: CaseDocument;
  focusChunkId?: string | null;
  highlightQuote?: string | null;
  highlightEntity?: string | null;
}

function DocumentReaderPane({
  document,
  focusChunkId,
  highlightQuote,
  highlightEntity,
}: DocumentReaderPaneProps) {
  const chunkRefs = useRef<Map<string, HTMLElement>>(new Map());
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (highlightQuote && containerRef.current) {
        const mark = containerRef.current.querySelector(
          'mark, tr[data-highlighted="quote"]'
        );
        if (mark) {
          mark.scrollIntoView({ behavior: "smooth", block: "center" });
          return;
        }
      }
      if (focusChunkId) {
        const el = chunkRefs.current.get(focusChunkId);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
    }, 90);
    return () => window.clearTimeout(timer);
  }, [focusChunkId, highlightQuote, document.doc_id]);

  return (
    <div
      ref={containerRef}
      className="scroll-pane flex-1 overflow-y-auto px-4 py-5 sm:px-6"
    >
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
          if (highlightQuote && (isFocused || !focusChunkId)) {
            const span = findFlexibleQuoteSpan(chunk.text, highlightQuote);
            if (span) {
              quoteSpans.push(span);
            }
          }
          const entitySpans = findEntitySpans(chunk.text, highlightEntity);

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
                isFocused || quoteSpans.length > 0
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
                <CsvLogTable
                  text={chunk.text}
                  spans={quoteSpans}
                  entitySpans={entitySpans}
                  scrollToHighlight={quoteSpans.length > 0}
                />
              ) : (
                <p className="max-w-prose whitespace-pre-wrap break-words text-[15.5px] leading-[1.72] text-ink">
                  <HighlightedText
                    text={chunk.text}
                    spans={quoteSpans}
                    entitySpans={entitySpans}
                  />
                </p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

interface DocumentReaderModalProps {
  document: CaseDocument;
  focusChunkId?: string | null;
  highlightQuote?: string | null;
  highlightEntity?: string | null;
  onClose: () => void;
}

export function DocumentReaderModal({
  document,
  focusChunkId,
  highlightQuote,
  highlightEntity,
  onClose,
}: DocumentReaderModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E1B4B]/35 p-0 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="exhibit-reader-title"
      onClick={onClose}
    >
      <div
        className="flex h-[100dvh] w-full max-w-4xl flex-col overflow-hidden border-0 bg-surface shadow-2xl sm:h-auto sm:max-h-[92vh] sm:rounded-lg sm:border sm:border-hairline-strong"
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
            {highlightEntity && (
              <p className="mt-1 text-[12px] text-ink-secondary">
                Highlighting mentions of{" "}
                <span className="rounded bg-amber/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber">
                  {highlightEntity}
                </span>
              </p>
            )}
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

        <DocumentReaderPane
          document={document}
          focusChunkId={focusChunkId}
          highlightQuote={highlightQuote}
          highlightEntity={highlightEntity}
        />

        <div className="flex items-center justify-between gap-3 border-t border-hairline bg-canvas px-4 py-3 text-[12px] text-ink-muted sm:px-6">
          <span>
            Fictional exhibit · {document.chunk_count}{" "}
            {document.chunk_count === 1 ? "chunk" : "chunks"} · Press Esc to
            close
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

interface SplitDocumentModalProps {
  left: { document: CaseDocument; chunkId?: string | null; quote?: string | null };
  right: { document: CaseDocument; chunkId?: string | null; quote?: string | null };
  topic?: string;
  onClose: () => void;
}

export function SplitDocumentModal({
  left,
  right,
  topic,
  onClose,
}: SplitDocumentModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E1B4B]/35 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="split-viewer-title"
      onClick={onClose}
    >
      <div
        className="flex h-[100dvh] w-full max-w-[1400px] flex-col overflow-hidden border-0 bg-surface shadow-2xl sm:h-[92vh] sm:rounded-lg sm:border sm:border-hairline-strong"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-hairline bg-canvas px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <p className="font-mono text-[11.5px] font-semibold text-conflict">
              SIDE-BY-SIDE CONFLICT COMPARISON
            </p>
            <h2
              id="split-viewer-title"
              className="truncate font-serif text-[19px] font-semibold text-ink"
            >
              {topic ?? `${left.document.doc_id} vs. ${right.document.doc_id}`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close split document view"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-hairline bg-elevated text-ink-secondary hover:border-amber hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-hairline overflow-y-auto lg:grid-cols-2 lg:divide-x lg:divide-y-0 lg:overflow-hidden">
          <div className="flex min-h-[42vh] flex-col lg:min-h-0">
            <div className="border-b border-conflict-border bg-conflict-bg px-4 py-2.5 sm:px-6">
              <p className="font-mono text-[11.5px] font-semibold text-conflict">
                VERSION A · {left.document.doc_id} ({left.document.exhibit_ref})
              </p>
              <p className="truncate text-[13.5px] font-semibold text-ink">
                {left.document.title}
              </p>
            </div>
            <DocumentReaderPane
              document={left.document}
              focusChunkId={left.chunkId}
              highlightQuote={left.quote}
            />
          </div>

          <div className="flex min-h-[42vh] flex-col lg:min-h-0">
            <div className="border-b border-conflict-border bg-conflict-bg px-4 py-2.5 sm:px-6">
              <p className="font-mono text-[11.5px] font-semibold text-conflict">
                VERSION B · {right.document.doc_id} ({right.document.exhibit_ref})
              </p>
              <p className="truncate text-[13.5px] font-semibold text-ink">
                {right.document.title}
              </p>
            </div>
            <DocumentReaderPane
              document={right.document}
              focusChunkId={right.chunkId}
              highlightQuote={right.quote}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-hairline bg-canvas px-4 py-2.5 text-[12px] text-ink-muted sm:px-6">
          <span>
            Documents disagree — compare both primary records directly. Press
            Esc to close.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-md border border-hairline bg-elevated px-5 text-[13px] font-medium text-ink hover:border-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
