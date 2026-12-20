import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  FileSearch,
} from "lucide-react";
import type {
  QueryResultPayload,
  RetrievedChunk,
  VerifiedCitation,
} from "../types";
import {
  CsvLogTable,
  HighlightedText,
  isCsvLogChunk,
} from "./CsvLogTable";

interface EvidencePanelProps {
  activeResult: QueryResultPayload | null;
  focusedChunkId: string | null;
  onFocusConsumed: () => void;
  onOpenDocumentChunk: (docId: string, chunkId: string, quote?: string) => void;
}

type SimilarityBand = "all" | "high" | "medium" | "low";

function getSimilarityBand(similarity: number): Exclude<SimilarityBand, "all"> {
  if (similarity >= 0.7) return "high";
  if (similarity >= 0.55) return "medium";
  return "low";
}

const SIMILARITY_CHIPS: Array<{
  id: Exclude<SimilarityBand, "all">;
  label: string;
  title: string;
  activeClass: string;
}> = [
  {
    id: "high",
    label: "High",
    title: "High similarity (0.70 and above)",
    activeClass: "border-verified bg-verified-bg text-verified font-semibold",
  },
  {
    id: "medium",
    label: "Medium",
    title: "Medium similarity (0.55 to 0.69)",
    activeClass: "border-amber bg-elevated text-amber font-semibold",
  },
  {
    id: "low",
    label: "Low",
    title: "Low similarity (below 0.55)",
    activeClass: "border-abstain bg-abstain-bg text-abstain font-semibold",
  },
];

export function EvidencePanel({
  activeResult,
  focusedChunkId,
  onFocusConsumed,
  onOpenDocumentChunk,
}: EvidencePanelProps) {
  const [tab, setTab] = useState<"cited" | "retrieved">("cited");
  const [similarityFilter, setSimilarityFilter] =
    useState<SimilarityBand>("all");
  const [pulsingChunkId, setPulsingChunkId] = useState<string | null>(null);
  const itemRefs = useRef<Map<string, HTMLElement>>(new Map());

  const citedCount = activeResult?.citations.length ?? 0;

  useEffect(() => {
    if (!activeResult) return;
    setTab(activeResult.citations.length === 0 ? "retrieved" : "cited");
    setSimilarityFilter("all");
  }, [activeResult?.query_id]);

  useEffect(() => {
    if (!focusedChunkId || !activeResult) return;
    const isCited = activeResult.citations.some(
      (c) => c.chunk_id === focusedChunkId
    );
    setTab(isCited ? "cited" : "retrieved");
    setSimilarityFilter("all");

    const timer = window.setTimeout(() => {
      const el = itemRefs.current.get(focusedChunkId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        setPulsingChunkId(focusedChunkId);
        window.setTimeout(() => setPulsingChunkId(null), 1150);
      }
      onFocusConsumed();
    }, 80);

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

  const tabBandCounts = useMemo(() => {
    const counts = { high: 0, medium: 0, low: 0 };
    if (!activeResult) return counts;
    if (tab === "cited") {
      for (const g of citedGroups) {
        if (g.chunk) counts[getSimilarityBand(g.chunk.similarity)]++;
      }
    } else {
      for (const ch of activeResult.retrieved_chunks) {
        counts[getSimilarityBand(ch.similarity)]++;
      }
    }
    return counts;
  }, [activeResult, tab, citedGroups]);

  const visibleCitedGroups = useMemo(() => {
    if (similarityFilter === "all") return citedGroups;
    return citedGroups.filter(
      (g) => g.chunk && getSimilarityBand(g.chunk.similarity) === similarityFilter
    );
  }, [citedGroups, similarityFilter]);

  const visibleRetrievedChunks = useMemo(() => {
    if (!activeResult) return [];
    if (similarityFilter === "all") return activeResult.retrieved_chunks;
    return activeResult.retrieved_chunks.filter(
      (ch) => getSimilarityBand(ch.similarity) === similarityFilter
    );
  }, [activeResult, similarityFilter]);

  const renderSimilarityBar = (similarity: number, threshold: number) => {
    const pct = Math.max(4, Math.min(100, Math.round(similarity * 100)));
    const passes = similarity >= threshold;
    return (
      <div className="mt-2.5">
        <div className="flex items-center justify-between text-[11.5px] tabular-nums">
          <span className="text-ink-muted">Similarity score</span>
          <span
            className={`font-mono font-semibold ${
              passes ? "text-amber" : "text-abstain"
            }`}
          >
            {similarity.toFixed(3)} ({pct}%)
          </span>
        </div>
        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-canvas">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              passes
                ? "bg-gradient-to-r from-[#4338CA] to-[#0D9488]"
                : "bg-abstain"
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    );
  };

  return (
    <aside
      aria-label="Evidence panel"
      className="glow-surface flex h-full min-h-0 flex-col"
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
          className="mt-3 grid grid-cols-2 gap-1 rounded-md border border-hairline bg-canvas p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "cited"}
            onClick={() => setTab("cited")}
            className={`min-h-[44px] rounded-[5px] px-2.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
              tab === "cited"
                ? "bg-elevated text-amber"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            Cited ({citedCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "retrieved"}
            onClick={() => setTab("retrieved")}
            className={`min-h-[44px] rounded-[5px] px-2.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
              tab === "retrieved"
                ? "bg-elevated text-amber"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            Top 5 ({activeResult?.retrieved_chunks.length ?? 0})
          </button>
        </div>

        {activeResult && (
          <div
            role="group"
            aria-label="Filter evidence chunks by similarity"
            className="scroll-pane mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            {SIMILARITY_CHIPS.map((chip) => {
              const active = similarityFilter === chip.id;
              const count = tabBandCounts[chip.id];
              return (
                <button
                  key={chip.id}
                  type="button"
                  title={chip.title}
                  aria-pressed={active}
                  aria-label={`${chip.label} similarity (${count})`}
                  onClick={() =>
                    setSimilarityFilter((prev) =>
                      prev === chip.id ? "all" : chip.id
                    )
                  }
                  className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-md border px-2 text-[12px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                    active
                      ? chip.activeClass
                      : "border-hairline bg-surface font-medium text-ink-secondary hover:border-amber/60 hover:text-ink"
                  }`}
                >
                  <span>{chip.label}</span>
                  <span className="font-mono text-[11px] tabular-nums opacity-80">
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="scroll-pane flex-1 overflow-y-auto px-4 py-4">
        {!activeResult ? (
          <div className="flex h-full flex-col items-center justify-center px-3 py-12 text-center">
            <FileSearch
              className="h-8 w-8 text-amber/70"
              aria-hidden="true"
            />
            <p className="mt-3 font-serif text-[16px] font-medium text-ink">
              Evidence inspector ready
            </p>
            <p className="mt-1.5 max-w-[270px] text-[13.5px] leading-relaxed text-ink-muted">
              Ask a question to retrieve matching excerpts, similarity bars, and
              highlighted verbatim quotes.
            </p>
          </div>
        ) : tab === "cited" ? (
          citedGroups.length === 0 ? (
            <div className="rounded-lg border border-abstain-border bg-abstain-bg px-4 py-6 text-center">
              <p className="font-serif text-[15.5px] font-medium text-ink">
                No citations for this result
              </p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-secondary">
                {activeResult.abstained
                  ? "This query abstained due to insufficient evidence. View Top 5 to inspect the closest excerpts retrieved."
                  : "No verbatim quotes were supplied."}
              </p>
              <button
                type="button"
                onClick={() => setTab("retrieved")}
                className="mt-4 min-h-[44px] rounded-md border border-hairline bg-elevated px-4 text-[13px] font-medium text-amber hover:border-amber"
              >
                Inspect top 5 chunks
              </button>
            </div>
          ) : visibleCitedGroups.length === 0 ? (
            <div className="rounded-lg border border-hairline bg-canvas px-4 py-6 text-center">
              <p className="font-serif text-[15.5px] font-medium text-ink">
                No {similarityFilter} similarity chunks
              </p>
              <p className="mt-1 text-[13px] text-ink-secondary">
                No cited chunks match this similarity range.
              </p>
              <button
                type="button"
                onClick={() => setSimilarityFilter("all")}
                className="mt-3 min-h-[44px] rounded-md border border-hairline bg-surface px-4 text-[12.5px] font-medium text-amber hover:border-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
              >
                Show all chunks
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {visibleCitedGroups.map((group) => {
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
                const isCsv =
                  chunk && isCsvLogChunk(chunk.doc_type, chunk.text);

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
                    className={`rounded-lg border bg-elevated/75 p-4 transition-colors ${
                      allMatched
                        ? "border-hairline"
                        : "border-unverified-border"
                    } ${isPulsing ? "evidence-focus-pulse border-amber" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-[12px] font-semibold text-amber tabular-nums">
                          {group.chunk_id}
                        </span>
                        <h3 className="mt-0.5 text-[13.5px] font-semibold leading-snug text-ink">
                          {chunk?.doc_title ?? "Unmatched chunk reference"}
                        </h3>
                      </div>

                      {allMatched ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded border border-verified/45 bg-verified-bg px-2 py-0.5 text-[11px] font-semibold text-verified whitespace-nowrap">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Verified
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded border border-unverified/45 bg-unverified-bg px-2 py-0.5 text-[11px] font-semibold text-unverified whitespace-nowrap">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          Unverified
                        </span>
                      )}
                    </div>

                    {chunk &&
                      renderSimilarityBar(
                        chunk.similarity,
                        activeResult.threshold
                      )}

                    {/* Verbatim excerpt with exact quote highlighted in monospace */}
                    {chunk && (
                      <div className="mt-3">
                        {isCsv ? (
                          <CsvLogTable text={chunk.text} spans={spans} />
                        ) : (
                          <div className="whitespace-pre-wrap break-words rounded-md border border-hairline bg-canvas p-3 text-[13.5px] leading-[1.68] text-ink-secondary">
                            <HighlightedText text={chunk.text} spans={spans} />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Quoted snippet list for quick scanning in monospace */}
                    {citations.filter((c) => c.verified).length > 0 && (
                      <div className="mt-2.5 space-y-1.5">
                        {citations
                          .filter((c) => c.verified)
                          .map((q, i) => (
                            <p
                              key={i}
                              className="rounded border border-amber/30 bg-amber/10 px-2.5 py-1.5 font-mono text-[11.5px] leading-relaxed text-ink"
                            >
                              &ldquo;{q.quote}&rdquo;
                            </p>
                          ))}
                      </div>
                    )}

                    {unverifiedQuotes.map((uq, i) => (
                      <div
                        key={i}
                        className="mt-2.5 rounded-md border border-unverified-border bg-unverified-bg px-3 py-2 text-[12.5px] text-unverified"
                      >
                        <p className="font-semibold">
                          Quote could not be matched to source
                        </p>
                        {uq.quote && (
                          <p className="mt-1 font-mono text-[11.5px] text-ink-secondary">
                            &ldquo;{uq.quote}&rdquo;
                          </p>
                        )}
                      </div>
                    ))}

                    {chunk && (
                      <div className="mt-3 flex items-center justify-between border-t border-hairline pt-2">
                        <span className="text-[11.5px] text-ink-muted tabular-nums">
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
                          className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-[12.5px] font-medium text-amber underline-offset-2 hover:underline"
                        >
                          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          Open full document
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )
        ) : visibleRetrievedChunks.length === 0 ? (
          <div className="rounded-lg border border-hairline bg-canvas px-4 py-6 text-center">
            <p className="font-serif text-[15.5px] font-medium text-ink">
              No {similarityFilter} similarity chunks
            </p>
            <p className="mt-1 text-[13px] text-ink-secondary">
              No retrieved chunks match this similarity range.
            </p>
            <button
              type="button"
              onClick={() => setSimilarityFilter("all")}
              className="mt-3 min-h-[44px] rounded-md border border-hairline bg-surface px-4 text-[12.5px] font-medium text-amber hover:border-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
            >
              Show all chunks
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {visibleRetrievedChunks.map((chunk) => {
              const spans = verifiedSpansByChunk.get(chunk.chunk_id) ?? [];
              const isPulsing = pulsingChunkId === chunk.chunk_id;
              const isCsv = isCsvLogChunk(chunk.doc_type, chunk.text);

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
                  className={`rounded-lg border border-hairline bg-elevated/70 p-4 transition-colors ${
                    isPulsing ? "evidence-focus-pulse border-amber" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-1.5 font-mono text-[11.5px] text-ink-muted tabular-nums">
                        <span className="text-ink">#{chunk.rank}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-amber">
                          {chunk.chunk_id}
                        </span>
                      </div>
                      <h3 className="mt-0.5 text-[13.5px] font-semibold leading-snug text-ink">
                        {chunk.doc_title}
                      </h3>
                    </div>
                  </div>

                  {renderSimilarityBar(chunk.similarity, activeResult.threshold)}

                  <div className="mt-3">
                    {isCsv ? (
                      <CsvLogTable text={chunk.text} spans={spans} />
                    ) : (
                      <div className="whitespace-pre-wrap break-words rounded-md border border-hairline bg-canvas p-3 text-[13px] leading-[1.64] text-ink-secondary">
                        <HighlightedText text={chunk.text} spans={spans} />
                      </div>
                    )}
                  </div>

                  <div className="mt-2.5 flex items-center justify-between border-t border-hairline pt-2">
                    <span className="text-[11.5px] text-ink-muted">
                      {spans.length > 0
                        ? `${spans.length} cited ${spans.length === 1 ? "quote" : "quotes"}`
                        : "Retrieved context"}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenDocumentChunk(
                          chunk.doc_id,
                          chunk.chunk_id,
                          activeResult.citations.find(
                            (c) => c.chunk_id === chunk.chunk_id && c.verified
                          )?.quote
                        )
                      }
                      aria-label={`Open full document for ${chunk.doc_title}`}
                      className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-[12.5px] font-medium text-amber underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      Open full document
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
