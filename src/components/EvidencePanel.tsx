import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  FileSearch,
  ShieldX,
} from "lucide-react";
import type {
  QueryResultPayload,
  RetrievedChunk,
  VerifiedCitation,
} from "../types";

interface EvidencePanelProps {
  activeResult: QueryResultPayload | null;
  focusedChunkId: string | null;
  onFocusConsumed: () => void;
  onOpenDocumentChunk: (docId: string, chunkId: string, quote?: string) => void;
}

interface TextSegment {
  text: string;
  highlighted: boolean;
}

function splitTextBySpans(
  text: string,
  spans: Array<{ start: number; end: number }>
): TextSegment[] {
  if (spans.length === 0) {
    return [{ text, highlighted: false }];
  }

  const valid = spans
    .filter((s) => s.start >= 0 && s.end > s.start && s.end <= text.length)
    .sort((a, b) => a.start - b.start);

  if (valid.length === 0) {
    return [{ text, highlighted: false }];
  }

  // Merge overlapping spans so React never duplicates substrings
  const merged: Array<{ start: number; end: number }> = [valid[0]];
  for (let i = 1; i < valid.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = valid[i];
    if (curr.start <= prev.end) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push(curr);
    }
  }

  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const span of merged) {
    if (span.start > cursor) {
      segments.push({ text: text.slice(cursor, span.start), highlighted: false });
    }
    segments.push({ text: text.slice(span.start, span.end), highlighted: true });
    cursor = span.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), highlighted: false });
  }
  return segments;
}

function HighlightedText({
  text,
  spans,
}: {
  text: string;
  spans: Array<{ start: number; end: number }>;
}) {
  const segments = splitTextBySpans(text, spans);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.highlighted ? (
          <mark
            key={idx}
            className="rounded-[2px] bg-highlight px-0.5 text-ink"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        )
      )}
    </>
  );
}

export function EvidencePanel({
  activeResult,
  focusedChunkId,
  onFocusConsumed,
  onOpenDocumentChunk,
}: EvidencePanelProps) {
  const [tab, setTab] = useState<"cited" | "retrieved">("cited");
  const [pulsingChunkId, setPulsingChunkId] = useState<string | null>(null);
  const itemRefs = useRef<Map<string, HTMLElement>>(new Map());

  const citedCount = activeResult?.citations.length ?? 0;

  // When a new result arrives with zero citations (e.g., low-similarity abstain), default to Top 5 tab
  useEffect(() => {
    if (!activeResult) return;
    if (activeResult.citations.length === 0) {
      setTab("retrieved");
    } else {
      setTab("cited");
    }
  }, [activeResult?.query_id]);

  // Smoothly scroll and pulse targeted citation chunk
  useEffect(() => {
    if (!focusedChunkId || !activeResult) return;
    const isCited = activeResult.citations.some(
      (c) => c.chunk_id === focusedChunkId
    );
    const targetTab = isCited ? "cited" : "retrieved";
    setTab(targetTab);

    const timer = window.setTimeout(() => {
      const el = itemRefs.current.get(focusedChunkId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        setPulsingChunkId(focusedChunkId);
        window.setTimeout(() => setPulsingChunkId(null), 950);
      }
      onFocusConsumed();
    }, 60);

    return () => window.clearTimeout(timer);
  }, [focusedChunkId, activeResult, onFocusConsumed]);

  const retrievedById = useMemo(() => {
    const map = new Map<string, RetrievedChunk>();
    if (activeResult) {
      for (const ch of activeResult.retrieved_chunks) {
        map.set(ch.chunk_id, ch);
      }
    }
    return map;
  }, [activeResult]);

  // Group verified citation spans by chunk_id for clean Top 5 highlighting
  const verifiedSpansByChunk = useMemo(() => {
    const map = new Map<string, Array<{ start: number; end: number }>>();
    if (activeResult) {
      for (const c of activeResult.citations) {
        if (
          c.verified &&
          typeof c.match_start === "number" &&
          typeof c.match_end === "number"
        ) {
          const list = map.get(c.chunk_id) ?? [];
          list.push({ start: c.match_start, end: c.match_end });
          map.set(c.chunk_id, list);
        }
      }
    }
    return map;
  }, [activeResult]);

  // Group citations by chunk_id preserving order for the Cited tab
  const citedGroups = useMemo(() => {
    if (!activeResult) return [];
    const groups: Array<{
      chunk_id: string;
      chunk?: RetrievedChunk;
      citations: VerifiedCitation[];
    }> = [];
    const byId = new Map<string, number>();

    for (const cit of activeResult.citations) {
      const existingIdx = byId.get(cit.chunk_id);
      if (existingIdx !== undefined) {
        groups[existingIdx].citations.push(cit);
      } else {
        byId.set(cit.chunk_id, groups.length);
        groups.push({
          chunk_id: cit.chunk_id,
          chunk: retrievedById.get(cit.chunk_id),
          citations: [cit],
        });
      }
    }
    return groups;
  }, [activeResult, retrievedById]);

  return (
    <aside
      aria-label="Evidence panel"
      className="flex h-full min-h-0 flex-col bg-paper"
    >
      <div className="border-b border-hairline px-4 py-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-serif text-[17px] font-semibold tracking-tight text-ink">
            Evidence
          </h2>
          {activeResult && (
            <span className="font-mono text-[11px] text-ink-muted tabular-nums whitespace-nowrap shrink-0">
              Top {activeResult.top_similarity.toFixed(3)} · Min{" "}
              {activeResult.threshold.toFixed(2)}
            </span>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Evidence view"
          className="mt-3 grid grid-cols-2 gap-1 rounded-md bg-subtle p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "cited"}
            onClick={() => setTab("cited")}
            className={`min-h-[34px] rounded-[5px] px-2.5 py-1 text-[12px] font-medium transition-colors whitespace-nowrap ${
              tab === "cited"
                ? "bg-paper text-ink shadow-sm"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            Cited excerpts ({citedCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "retrieved"}
            onClick={() => setTab("retrieved")}
            className={`min-h-[34px] rounded-[5px] px-2.5 py-1 text-[12px] font-medium transition-colors whitespace-nowrap ${
              tab === "retrieved"
                ? "bg-paper text-ink shadow-sm"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            Top 5 chunks ({activeResult?.retrieved_chunks.length ?? 0})
          </button>
        </div>
      </div>

      <div className="scroll-pane flex-1 overflow-y-auto px-4 py-4">
        {!activeResult ? (
          <div className="flex h-full flex-col items-center justify-center px-3 py-12 text-center">
            <FileSearch
              className="h-7 w-7 text-ink-muted/70"
              aria-hidden="true"
            />
            <p className="mt-3 font-serif text-[15px] font-medium text-ink">
              Cited excerpts appear here
            </p>
            <p className="mt-1.5 max-w-[260px] text-[13px] leading-relaxed text-ink-muted">
              Ask a question about the Mercer Gallery case file to view cosine
              similarity matches and highlighted verbatim quotes.
            </p>
          </div>
        ) : tab === "cited" ? (
          citedGroups.length === 0 ? (
            <div className="rounded-lg border border-hairline bg-canvas px-4 py-6 text-center">
              <p className="font-serif text-[15px] font-medium text-ink">
                No citations in this response
              </p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-secondary">
                {activeResult.abstained
                  ? "The query abstained before generating citations. Switch to Top 5 chunks to inspect the closest passages retrieved from the file."
                  : "No verbatim quotes were supplied to verify this answer."}
              </p>
              <button
                type="button"
                onClick={() => setTab("retrieved")}
                className="mt-3 min-h-[38px] rounded-md border border-hairline bg-paper px-3.5 py-1.5 text-[12.5px] font-medium text-navy hover:bg-subtle"
              >
                Inspect top 5 chunks
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {citedGroups.map((group) => {
                const { chunk, citations } = group;
                const allMatched = citations.every((c) => c.verified);
                const spans = citations
                  .filter(
                    (c) =>
                      c.verified &&
                      typeof c.match_start === "number" &&
                      typeof c.match_end === "number"
                  )
                  .map((c) => ({
                    start: c.match_start as number,
                    end: c.match_end as number,
                  }));
                const unverifiedQuotes = citations.filter((c) => !c.verified);
                const isPulsing = pulsingChunkId === group.chunk_id;

                return (
                  <article
                    key={group.chunk_id}
                    ref={(el) => {
                      if (el) {
                        itemRefs.current.set(group.chunk_id, el);
                      } else {
                        itemRefs.current.delete(group.chunk_id);
                      }
                    }}
                    className={`rounded-lg border bg-canvas/60 p-3.5 transition-colors ${
                      allMatched ? "border-hairline" : "border-[#FCA5A5]"
                    } ${isPulsing ? "evidence-focus-pulse border-navy" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-mono text-ink-muted tabular-nums">
                          <span className="font-semibold text-navy">
                            {group.chunk_id}
                          </span>
                          {chunk && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{chunk.exhibit_ref}</span>
                              <span aria-hidden="true">·</span>
                              <span>sim {chunk.similarity.toFixed(3)}</span>
                            </>
                          )}
                        </div>
                        <h3 className="mt-0.5 truncate text-[13px] font-semibold text-ink">
                          {chunk?.doc_title ?? "Unmatched chunk reference"}
                        </h3>
                      </div>

                      {allMatched ? (
                        <span
                          className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#166534] whitespace-nowrap"
                          title="Quote verified verbatim inside chunk"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Verified
                        </span>
                      ) : (
                        <span
                          className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#991B1B] whitespace-nowrap"
                          title="Quote could not be verified verbatim"
                        >
                          <ShieldX className="h-3.5 w-3.5" aria-hidden="true" />
                          Unverified
                        </span>
                      )}
                    </div>

                    {chunk && (
                      <div className="mt-2.5 font-serif text-[14px] leading-[1.68] text-ink">
                        <HighlightedText text={chunk.text} spans={spans} />
                      </div>
                    )}

                    {unverifiedQuotes.map((uq, i) => (
                      <div
                        key={i}
                        className="mt-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12.5px] leading-relaxed text-[#7F1D1D]"
                      >
                        <p className="font-semibold">
                          Unverified quote ({uq.reason ?? "No exact match"})
                        </p>
                        {uq.quote && (
                          <p className="mt-1 font-serif italic">
                            &ldquo;{uq.quote}&rdquo;
                          </p>
                        )}
                      </div>
                    ))}

                    {chunk && (
                      <div className="mt-3 flex items-center justify-between border-t border-hairline/80 pt-2">
                        <span className="text-[11px] text-ink-muted tabular-nums">
                          Rank #{chunk.rank} · {chunk.doc_date}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenDocumentChunk(
                              chunk.doc_id,
                              chunk.chunk_id,
                              citations.find((c) => c.verified)?.quote
                            )
                          }
                          className="flex items-center gap-1 text-[12px] font-medium text-navy underline-offset-2 hover:underline"
                        >
                          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          Open exhibit
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )
        ) : (
          <div className="space-y-3.5">
            {activeResult.retrieved_chunks.map((chunk) => {
              const meetsThreshold = chunk.similarity >= activeResult.threshold;
              const spans = verifiedSpansByChunk.get(chunk.chunk_id) ?? [];
              const pct = Math.max(0, Math.min(100, Math.round(chunk.similarity * 100)));
              const isPulsing = pulsingChunkId === chunk.chunk_id;

              return (
                <article
                  key={chunk.chunk_id}
                  ref={(el) => {
                    if (el) {
                      itemRefs.current.set(chunk.chunk_id, el);
                    } else {
                      itemRefs.current.delete(chunk.chunk_id);
                    }
                  }}
                  className={`rounded-lg border border-hairline bg-canvas/50 p-3.5 transition-colors ${
                    isPulsing ? "evidence-focus-pulse border-navy" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-1.5 font-mono text-[11px] text-ink-muted tabular-nums">
                        <span className="font-semibold text-ink">#{chunk.rank}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-navy">
                          {chunk.chunk_id}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{chunk.exhibit_ref}</span>
                      </div>
                      <h3 className="mt-0.5 truncate text-[13px] font-semibold text-ink">
                        {chunk.doc_title}
                      </h3>
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`font-mono text-[12px] font-semibold tabular-nums ${
                          meetsThreshold ? "text-navy" : "text-[#92400E]"
                        }`}
                      >
                        {chunk.similarity.toFixed(3)}
                      </div>
                      <div className="text-[10.5px] text-ink-muted">
                        {meetsThreshold ? "≥ threshold" : "< threshold"}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-hairline/70">
                    <div
                      className={`h-full rounded-full ${
                        meetsThreshold ? "bg-navy" : "bg-[#D97706]"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="mt-2.5 font-serif text-[13.5px] leading-[1.64] text-ink">
                    <HighlightedText text={chunk.text} spans={spans} />
                  </div>

                  <div className="mt-2.5 flex items-center justify-between border-t border-hairline/80 pt-2">
                    <span className="text-[11px] text-ink-muted">
                      {spans.length > 0
                        ? `${spans.length} cited ${spans.length === 1 ? "quote" : "quotes"}`
                        : "Not directly cited"}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenDocumentChunk(chunk.doc_id, chunk.chunk_id)
                      }
                      className="flex items-center gap-1 text-[12px] font-medium text-navy underline-offset-2 hover:underline"
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      Open exhibit
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
