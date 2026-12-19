import { useMemo, useState } from "react";
import { FileText, Search, X } from "lucide-react";
import type { CaseDocument } from "../types";

interface DocumentListPanelProps {
  caseId: string;
  caseTitle: string;
  documents: CaseDocument[];
  totalChunks: number;
  citedDocCounts: Map<string, number>;
  activeDocId: string | null;
  onSelectDocument: (doc: CaseDocument) => void;
}

export function DocumentListPanel({
  caseId,
  caseTitle,
  documents,
  totalChunks,
  citedDocCounts,
  activeDocId,
  onSelectDocument,
}: DocumentListPanelProps) {
  const [searchTerm, setSearchTerm] = useState("");

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (doc) =>
        doc.title.toLowerCase().includes(q) ||
        doc.type.toLowerCase().includes(q) ||
        doc.exhibit_ref.toLowerCase().includes(q) ||
        doc.author.toLowerCase().includes(q) ||
        doc.doc_id.toLowerCase().includes(q) ||
        doc.summary.toLowerCase().includes(q)
    );
  }, [documents, searchTerm]);

  return (
    <aside
      aria-label="Case documents"
      className="flex h-full min-h-0 flex-col bg-paper"
    >
      <div className="border-b border-hairline px-4 py-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-serif text-[17px] font-semibold tracking-tight text-ink">
            Case Documents
          </h2>
          <span className="font-mono text-[11px] text-ink-muted tabular-nums whitespace-nowrap shrink-0">
            {documents.length} files · {totalChunks} chunks
          </span>
        </div>
        <p className="mt-1 truncate text-xs text-ink-muted">
          {caseId} · {caseTitle}
        </p>

        <div className="relative mt-3">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter exhibits..."
            aria-label="Filter case documents"
            className="w-full rounded-md border border-hairline bg-canvas py-2 pl-8 pr-8 text-[13px] text-ink placeholder:text-ink-muted focus:border-navy focus:bg-paper focus:outline-none focus-visible:ring-2 focus-visible:ring-navy/20"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              aria-label="Clear filter"
              className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-ink-muted hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="scroll-pane flex-1 overflow-y-auto divide-y divide-hairline/80">
        {filtered.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="text-[13px] text-ink-secondary">
              No exhibits match &ldquo;{searchTerm}&rdquo;.
            </p>
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              className="mt-2 text-xs font-medium text-navy underline-offset-2 hover:underline"
            >
              Clear search
            </button>
          </div>
        ) : (
          filtered.map((doc) => {
            const citedCount = citedDocCounts.get(doc.doc_id) ?? 0;
            const isActive = activeDocId === doc.doc_id;
            return (
              <button
                key={doc.doc_id}
                type="button"
                onClick={() => onSelectDocument(doc)}
                className={`group flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-navy ${
                  isActive ? "bg-subtle/90" : "hover:bg-canvas"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-[11px] font-medium text-ink-muted tabular-nums">
                    {doc.doc_id} · {doc.exhibit_ref}
                  </span>
                  {citedCount > 0 && (
                    <span className="font-mono text-[11px] font-semibold text-navy tabular-nums whitespace-nowrap shrink-0">
                      {citedCount} cited
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <FileText
                    className="h-3.5 w-3.5 shrink-0 text-ink-muted group-hover:text-navy"
                    aria-hidden="true"
                  />
                  <span className="font-serif text-[14.5px] font-medium leading-snug text-ink group-hover:text-navy">
                    {doc.title}
                  </span>
                </div>

                <p className="line-clamp-2 text-[12px] leading-relaxed text-ink-secondary">
                  {doc.summary}
                </p>

                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-ink-muted tabular-nums">
                  <span>{doc.type}</span>
                  <span aria-hidden="true">·</span>
                  <span>{doc.date}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {doc.chunk_count} {doc.chunk_count === 1 ? "chunk" : "chunks"}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
