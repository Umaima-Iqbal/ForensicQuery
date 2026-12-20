import { useEffect } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  History,
  Scale,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import type { QueryResultPayload } from "../types";

interface HistoryDrawerProps {
  results: QueryResultPayload[];
  selectedQueryId: string | null;
  onSelectResult: (queryId: string) => void;
  onClose: () => void;
}

function downloadBlob(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvEscape(value: string): string {
  const safe = value.replace(/"/g, '""');
  return `"${safe}"`;
}

export function HistoryDrawer({
  results,
  selectedQueryId,
  onSelectResult,
  onClose,
}: HistoryDrawerProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleExportJson = () => {
    const payload = results.map((r) => ({
      timestamp: r.timestamp,
      question: r.question,
      status: r.abstained
        ? "abstained"
        : r.conflicts.length > 0
          ? `${r.verification_status}_conflict`
          : r.verification_status,
      threshold: r.threshold,
      top_similarity: r.top_similarity,
      confidence: r.confidence,
      cited_chunk_ids: r.citations.map((c) => c.chunk_id),
      feedback: r.feedback ?? null,
      answer: r.answer,
      conflicts: r.conflicts,
    }));
    downloadBlob(
      "ForensicQuery-audit-log.json",
      JSON.stringify(payload, null, 2),
      "application/json"
    );
  };

  const handleExportCsv = () => {
    const header = [
      "timestamp",
      "question",
      "status",
      "threshold",
      "top_similarity",
      "confidence",
      "cited_chunk_ids",
      "feedback",
    ].join(",");
    const lines = results.map((r) => {
      const status = r.abstained
        ? "abstained"
        : r.conflicts.length > 0
          ? `${r.verification_status}_conflict`
          : r.verification_status;
      return [
        csvEscape(r.timestamp),
        csvEscape(r.question),
        csvEscape(status),
        r.threshold.toFixed(2),
        r.top_similarity.toFixed(3),
        csvEscape(r.confidence),
        csvEscape(r.citations.map((c) => c.chunk_id).join("; ")),
        csvEscape(r.feedback ?? ""),
      ].join(",");
    });
    downloadBlob(
      "ForensicQuery-audit-log.csv",
      [header, ...lines].join("\n"),
      "text/csv;charset=utf-8"
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#1E1B4B]/25 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-drawer-title"
      onClick={onClose}
    >
      <div
        className="flex h-[100dvh] w-full max-w-md flex-col border-0 bg-surface shadow-2xl sm:border-l sm:border-hairline-strong"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-hairline px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-amber" aria-hidden="true" />
              <h2
                id="history-drawer-title"
                className="font-serif text-[19px] font-semibold text-ink"
              >
                Session Audit Log
              </h2>
            </div>
            <p className="mt-1 text-[12.5px] text-ink-muted">
              {results.length} {results.length === 1 ? "query" : "queries"} in
              this session. Click any entry to reload it.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close history drawer"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-hairline bg-elevated text-ink-secondary hover:border-amber hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-hairline bg-canvas px-5 py-3">
          <button
            type="button"
            disabled={results.length === 0}
            onClick={handleExportJson}
            aria-label="Export session audit log as JSON"
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md border border-hairline bg-surface px-3 text-[12.5px] font-semibold text-ink hover:border-amber hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-45 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            <Download className="h-4 w-4 text-amber" aria-hidden="true" />
            Export JSON
          </button>
          <button
            type="button"
            disabled={results.length === 0}
            onClick={handleExportCsv}
            aria-label="Export session audit log as CSV"
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md border border-hairline bg-surface px-3 text-[12.5px] font-semibold text-ink hover:border-amber hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-45 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            <Download className="h-4 w-4 text-amber" aria-hidden="true" />
            Export CSV
          </button>
        </div>

        <div className="scroll-pane flex-1 overflow-y-auto p-4">
          {results.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-4 text-center">
              <History
                className="h-8 w-8 text-ink-muted/60"
                aria-hidden="true"
              />
              <p className="mt-3 font-serif text-[16px] font-medium text-ink">
                No queries logged yet
              </p>
              <p className="mt-1 text-[13px] text-ink-muted">
                Every question asked in this session is recorded here with its
                status, threshold, and cited chunks.
              </p>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {[...results].reverse().map((entry) => {
                const isSelected = entry.query_id === selectedQueryId;
                const timeLabel = (() => {
                  try {
                    return new Date(entry.timestamp).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    });
                  } catch {
                    return "";
                  }
                })();
                const citedIds = Array.from(
                  new Set(entry.citations.map((c) => c.chunk_id))
                );
                return (
                  <li key={entry.query_id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectResult(entry.query_id);
                        onClose();
                      }}
                      className={`w-full rounded-lg border p-3.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                        isSelected
                          ? "border-amber bg-elevated"
                          : "border-hairline bg-canvas/70 hover:border-amber/60 hover:bg-elevated/60"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                          {timeLabel} · Thr {entry.threshold.toFixed(2)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {entry.feedback === "up" && (
                            <ThumbsUp
                              className="h-3.5 w-3.5 text-verified"
                              aria-label="Marked helpful"
                            />
                          )}
                          {entry.feedback === "down" && (
                            <ThumbsDown
                              className="h-3.5 w-3.5 text-unverified"
                              aria-label="Marked not helpful"
                            />
                          )}
                          {entry.abstained ? (
                            <span className="inline-flex items-center gap-1 rounded border border-abstain-border bg-abstain-bg px-2 py-0.5 text-[11px] font-semibold text-abstain">
                              <Scale className="h-3 w-3" aria-hidden="true" />
                              Abstain
                            </span>
                          ) : entry.verification_status === "unverified" ? (
                            <span className="inline-flex items-center gap-1 rounded border border-unverified-border bg-unverified-bg px-2 py-0.5 text-[11px] font-semibold text-unverified">
                              <AlertTriangle
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                              Unverified
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded border border-verified-border bg-verified-bg px-2 py-0.5 text-[11px] font-semibold text-verified">
                              <CheckCircle2
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                              Verified
                            </span>
                          )}
                        </div>
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-[13.5px] font-medium leading-snug text-ink">
                        {entry.question}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1">
                        {citedIds.length === 0 ? (
                          <span className="font-mono text-[10.5px] text-ink-muted">
                            No cited chunks
                          </span>
                        ) : (
                          citedIds.map((id) => (
                            <span
                              key={id}
                              className="rounded border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10.5px] text-amber"
                            >
                              {id}
                            </span>
                          ))
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
