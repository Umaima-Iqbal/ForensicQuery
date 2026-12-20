import { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  FileDown,
  HelpCircle,
  Scale,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import type { QueryResultPayload } from "../types";

export interface SplitDocRef {
  docId: string;
  chunkId?: string;
  quote?: string;
}

interface AnswerCardProps {
  result: QueryResultPayload;
  isSelected: boolean;
  onSelect: () => void;
  onCitationClick: (chunkId: string) => void;
  onOpenSplitDocs?: (
    left: SplitDocRef,
    right: SplitDocRef,
    topic?: string
  ) => void;
  onExportSinglePdf?: (result: QueryResultPayload) => void;
  onFeedback?: (queryId: string, feedback: "up" | "down" | null) => void;
}

const CHUNK_ID_REGEX = /(DOC-?\d{2}-C\d{2})/g;
const DOC_REF_REGEX = /(DOC-?\d{2}(?:-C\d{2})?)/g;

interface ParsedConflict {
  topic?: string;
  versionAText: string;
  versionASources: string[];
  versionBText: string;
  versionBSources: string[];
}

interface ChipPreview {
  title: string;
  quoteSnippet: string;
}

function extractSources(text: string): string[] {
  const matches = text.match(DOC_REF_REGEX) ?? [];
  return Array.from(new Set(matches));
}

function parseDocId(sourceRef: string): string {
  const m = sourceRef.match(/^(DOC-?\d{2})/);
  return m ? m[1] : sourceRef;
}

function truncate80(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= 80) return cleaned;
  return `${cleaned.slice(0, 80).trimEnd()}…`;
}

function buildChipPreview(
  chunkId: string,
  result: QueryResultPayload,
  explicitQuote?: string
): ChipPreview {
  const chunk =
    result.retrieved_chunks.find((c) => c.chunk_id === chunkId) ??
    result.retrieved_chunks.find((c) => c.doc_id === parseDocId(chunkId));
  const citation = result.citations.find((c) => c.chunk_id === chunkId);
  const title = chunk?.doc_title ?? citation?.doc_title ?? parseDocId(chunkId);
  const rawQuote = explicitQuote ?? citation?.quote ?? chunk?.text ?? "";
  return {
    title,
    quoteSnippet: truncate80(rawQuote || "Click to inspect chunk in Evidence panel."),
  };
}

function parseConflictPair(raw: string): ParsedConflict {
  let working = raw.trim();
  let topic: string | undefined;

  const colonIdx = working.indexOf(":");
  if (colonIdx > 0 && colonIdx < 48) {
    const candidate = working.slice(0, colonIdx).trim();
    if (!candidate.includes("DOC")) {
      topic = candidate;
      working = working.slice(colonIdx + 1).trim();
    }
  }

  const splitPatterns = [
    /[,;]?\s+\bwhereas\b\s+/i,
    /[,;]?\s+\bwhile\b\s+/i,
    /[.;]\s+\bhowever,?\b\s+/i,
    /[,;]?\s+\bcompared to\b\s+/i,
    /[,;]?\s+\bin contrast,?\b\s+/i,
    /[,;]?\s+\bbut\b\s+/i,
  ];

  for (const pat of splitPatterns) {
    const match = pat.exec(working);
    if (match && match.index > 18) {
      const left = working.slice(0, match.index).trim().replace(/[.,;]+$/, "");
      const right = working
        .slice(match.index + match[0].length)
        .trim()
        .replace(/^the\s+/i, (m) => m);
      if (left.length > 0 && right.length > 0) {
        return {
          topic,
          versionAText: left,
          versionASources: extractSources(left),
          versionBText: right.charAt(0).toUpperCase() + right.slice(1),
          versionBSources: extractSources(right),
        };
      }
    }
  }

  const sentences = working.split(/(?<=\.)\s+(?=[A-Z])/);
  if (sentences.length >= 2) {
    const left = sentences[0].trim();
    const right = sentences.slice(1).join(" ").trim();
    return {
      topic,
      versionAText: left,
      versionASources: extractSources(left),
      versionBText: right,
      versionBSources: extractSources(right),
    };
  }

  const allSources = extractSources(working);
  return {
    topic,
    versionAText: working,
    versionASources: allSources.slice(0, 1),
    versionBText:
      allSources.length > 1
        ? `See conflicting record referenced in ${allSources.slice(1).join(", ")}.`
        : "Conflicting account noted in retrieved records.",
    versionBSources: allSources.slice(1),
  };
}

function resolveDocRef(
  sourceId: string,
  result: QueryResultPayload
): SplitDocRef {
  const docId = parseDocId(sourceId);
  const exactChunk = result.retrieved_chunks.find(
    (c) => c.chunk_id === sourceId
  );
  const chunk =
    exactChunk ?? result.retrieved_chunks.find((c) => c.doc_id === docId);
  const cit =
    result.citations.find((c) => c.chunk_id === (chunk?.chunk_id ?? sourceId)) ??
    result.citations.find((c) => c.doc_id === docId);
  return {
    docId: chunk?.doc_id ?? docId,
    chunkId: chunk?.chunk_id,
    quote: cit?.verified ? cit.quote : undefined,
  };
}

function CitationTooltip({ preview }: { preview: ChipPreview }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none hidden sm:block sm:invisible absolute bottom-full left-1/2 z-30 mb-2 w-64 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-md border border-hairline-strong bg-surface p-2.5 text-left opacity-0 shadow-lg transition-opacity duration-150 sm:group-hover/chip:visible sm:group-hover/chip:opacity-100 sm:group-focus-visible/chip:visible sm:group-focus-visible/chip:opacity-100"
    >
      <span className="block truncate font-sans text-[11.5px] font-semibold text-ink">
        {preview.title}
      </span>
      <span className="mt-1 block whitespace-normal font-mono text-[11px] leading-snug text-ink-secondary">
        &ldquo;{preview.quoteSnippet}&rdquo;
      </span>
    </span>
  );
}

function renderLinkedAnswer(
  text: string,
  result: QueryResultPayload,
  knownChunkIds: Set<string>,
  onSelect: () => void,
  onCitationClick: (chunkId: string) => void
) {
  const parts = text.split(CHUNK_ID_REGEX);
  return parts.map((part, idx) => {
    if (knownChunkIds.has(part)) {
      const preview = buildChipPreview(part, result);
      return (
        <span key={idx} className="group/chip relative inline-block align-baseline">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelect();
              onCitationClick(part);
            }}
            aria-label={`Jump to citation ${part} in ${preview.title}`}
            className="mx-0.5 inline-flex min-h-[28px] items-center rounded border border-amber/40 bg-amber/12 px-1.5 py-0.5 align-baseline font-mono text-[12.5px] font-medium text-amber transition-colors hover:bg-amber/22 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            [{part}]
          </button>
          <CitationTooltip preview={preview} />
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function formatCopyText(result: QueryResultPayload): string {
  const lines: string[] = [
    `Question: ${result.question}`,
    `Status: ${result.abstained ? "ABSTAIN" : result.verification_status.toUpperCase()} | Confidence: ${result.confidence} | Top similarity: ${result.top_similarity.toFixed(3)}`,
    "",
    result.answer,
  ];
  if (result.model_note) {
    lines.push("", `Note: ${result.model_note}`);
  }
  if (result.conflicts.length > 0) {
    lines.push("", "Conflicts (Documents disagree):");
    for (const c of result.conflicts) {
      lines.push(`- ${c}`);
    }
  }
  if (result.citations.length > 0) {
    lines.push("", "Citations:");
    for (const cit of result.citations) {
      const flag = cit.verified ? "VERIFIED" : "UNVERIFIED";
      lines.push(`- [${cit.chunk_id}] (${flag}) "${cit.quote}"`);
    }
  }
  lines.push("", "Fictional data. AI output is a lead, not proof.");
  return lines.join("\n");
}

function SourceChipButton({
  sourceId,
  result,
  retrievedChunkIds,
  onSelect,
  onCitationClick,
}: {
  sourceId: string;
  result: QueryResultPayload;
  retrievedChunkIds: string[];
  onSelect: () => void;
  onCitationClick: (chunkId: string) => void;
}) {
  const targetChunkId = retrievedChunkIds.includes(sourceId)
    ? sourceId
    : retrievedChunkIds.find((id) => id.startsWith(sourceId)) ?? sourceId;

  const isClickable = retrievedChunkIds.includes(targetChunkId);
  const preview = buildChipPreview(targetChunkId, result);

  return (
    <span className="group/chip relative inline-block">
      <button
        type="button"
        disabled={!isClickable}
        onClick={(e) => {
          e.stopPropagation();
          if (!isClickable) return;
          onSelect();
          onCitationClick(targetChunkId);
        }}
        aria-label={`Inspect source ${sourceId} in ${preview.title}`}
        className="inline-flex min-h-[44px] items-center rounded border border-conflict/40 bg-conflict-bg px-2.5 font-mono text-[11.5px] font-medium text-conflict transition-colors hover:border-conflict hover:bg-conflict/20 disabled:cursor-default disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
      >
        [{sourceId}]
      </button>
      <CitationTooltip preview={preview} />
    </span>
  );
}

function getAbstainPlainReason(result: QueryResultPayload): string {
  if (result.abstain_reason === "low_similarity") {
    return `The closest excerpt scored ${result.top_similarity.toFixed(3)}, which is below the ${result.threshold.toFixed(2)} similarity threshold, so no answer was generated.`;
  }
  if (result.model_note && result.model_note.trim().length > 0) {
    return result.model_note.trim();
  }
  return "The retrieved excerpts did not contain explicit evidence to answer this question reliably.";
}

function WhyThisAnswerPanel({
  result,
  onSelect,
  onCitationClick,
}: {
  result: QueryResultPayload;
  onSelect: () => void;
  onCitationClick: (chunkId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const verifiedCitations = result.citations.filter((c) => c.verified);
  const unverifiedCitations = result.citations.filter((c) => !c.verified);
  const topPassedThreshold = result.top_similarity >= result.threshold;

  const finalStatusLabel = result.abstained
    ? "Abstain"
    : result.conflicts.length > 0
      ? result.verification_status === "unverified"
        ? "Unverified · Conflict"
        : "Verified · Conflict"
      : result.verification_status === "unverified"
        ? "Unverified"
        : "Verified";

  const statusClasses = result.abstained
    ? "border-abstain-border bg-abstain-bg text-abstain"
    : result.verification_status === "unverified"
      ? "border-unverified-border bg-unverified-bg text-unverified"
      : result.conflicts.length > 0
        ? "border-conflict-border bg-conflict-bg text-conflict"
        : "border-verified-border bg-verified-bg text-verified";

  return (
    <div className="mt-4 border-t border-hairline/80 pt-3">
      <button
        type="button"
        aria-expanded={open}
        aria-label="Toggle explanation of how this answer was verified"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-md border border-hairline bg-canvas/80 px-3.5 text-[13px] font-medium text-ink transition-colors hover:border-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
      >
        <span className="flex items-center gap-2">
          <HelpCircle className="h-4 w-4 text-amber" aria-hidden="true" />
          Why this answer?
        </span>
        {open ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="mt-2.5 space-y-3 rounded-md border border-hairline bg-canvas p-3.5 text-[12.5px] text-ink-secondary"
        >
          {/* Final status + abstain plain-English reason */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-ink">Final status</span>
            <span
              className={`inline-flex items-center rounded border px-2 py-0.5 text-[11.5px] font-semibold ${statusClasses}`}
            >
              {finalStatusLabel}
            </span>
          </div>

          {result.abstained && (
            <p className="rounded border border-abstain-border bg-abstain-bg px-3 py-2 text-[12.5px] leading-relaxed text-ink">
              <strong className="text-abstain">Why it abstained:</strong>{" "}
              {getAbstainPlainReason(result)}
            </p>
          )}

          {/* Top similarity vs threshold */}
          <div className="space-y-1.5 border-t border-hairline/70 pt-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <span className="font-medium text-ink">
                Top similarity vs threshold
              </span>
              <span className="font-mono text-[12px]">
                <strong
                  className={
                    topPassedThreshold ? "text-verified" : "text-abstain"
                  }
                >
                  {result.top_similarity.toFixed(3)}
                </strong>{" "}
                {topPassedThreshold ? "≥" : "<"} {result.threshold.toFixed(2)}
                <span className="ml-1.5 font-sans text-[11.5px] text-ink-muted">
                  ({topPassedThreshold ? "passed" : "below threshold"})
                </span>
              </span>
            </div>
            <div className="relative h-2 w-full overflow-hidden rounded-full bg-elevated">
              <div
                className={`h-full rounded-full transition-all ${
                  topPassedThreshold ? "bg-verified" : "bg-abstain"
                }`}
                style={{
                  width: `${Math.min(100, Math.max(2, Math.round(result.top_similarity * 100)))}%`,
                }}
              />
              <span
                aria-hidden="true"
                title={`Threshold ${result.threshold.toFixed(2)}`}
                className="absolute top-0 h-full w-0.5 bg-ink"
                style={{
                  left: `${Math.min(99, Math.max(1, Math.round(result.threshold * 100)))}%`,
                }}
              />
            </div>
          </div>

          {/* Top 5 retrieved chunks with similarity bars */}
          {result.retrieved_chunks.length > 0 && (
            <div className="space-y-2 border-t border-hairline/70 pt-2.5">
              <p className="font-medium text-ink">
                Top-{result.retrieved_chunks.length} retrieved chunks
              </p>
              <ul className="space-y-2">
                {result.retrieved_chunks.map((chunk) => {
                  const pct = Math.min(
                    100,
                    Math.max(2, Math.round(chunk.similarity * 100))
                  );
                  const meets = chunk.similarity >= result.threshold;
                  return (
                    <li key={chunk.chunk_id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onSelect();
                            onCitationClick(chunk.chunk_id);
                          }}
                          aria-label={`Open chunk ${chunk.chunk_id} in Evidence panel`}
                          className="truncate text-left font-mono text-[11.5px] font-medium text-amber underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                        >
                          [{chunk.chunk_id}]{" "}
                          <span className="font-sans text-ink-secondary">
                            {chunk.doc_title}
                          </span>
                        </button>
                        <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-ink-muted">
                          {chunk.similarity.toFixed(3)}
                        </span>
                      </div>
                      <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-elevated">
                        <div
                          className={`h-full rounded-full ${
                            meets ? "bg-amber" : "bg-abstain/60"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                        <span
                          aria-hidden="true"
                          className="absolute top-0 h-full w-0.5 bg-ink/60"
                          style={{
                            left: `${Math.min(99, Math.max(1, Math.round(result.threshold * 100)))}%`,
                          }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Citations verification breakdown */}
          <div className="space-y-1.5 border-t border-hairline/70 pt-2.5">
            <p className="font-medium text-ink tabular-nums">
              Citations verified: {verifiedCitations.length} of{" "}
              {result.citations.length}
            </p>
            {result.citations.length === 0 ? (
              <p className="text-[12px] text-ink-muted">
                No quotes were cited for this response.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {verifiedCitations.map((c, idx) => (
                  <button
                    key={`v-${c.chunk_id}-${idx}`}
                    type="button"
                    onClick={() => {
                      onSelect();
                      onCitationClick(c.chunk_id);
                    }}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded border border-verified-border bg-verified-bg px-2 font-mono text-[11px] font-medium text-verified hover:border-verified focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                    {c.chunk_id}
                  </button>
                ))}
                {unverifiedCitations.map((c, idx) => (
                  <button
                    key={`u-${c.chunk_id}-${idx}`}
                    type="button"
                    onClick={() => {
                      onSelect();
                      onCitationClick(c.chunk_id);
                    }}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded border border-unverified-border bg-unverified-bg px-2 font-mono text-[11px] font-medium text-unverified hover:border-unverified focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                  >
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    {c.chunk_id} unverified
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AnswerActionsBar({
  result,
  copied,
  onCopy,
  onExportSinglePdf,
  onFeedback,
}: {
  result: QueryResultPayload;
  copied: boolean;
  onCopy: (e: React.MouseEvent) => void;
  onExportSinglePdf?: (result: QueryResultPayload) => void;
  onFeedback?: (queryId: string, feedback: "up" | "down" | null) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={onCopy}
        aria-label="Copy answer with citations"
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-hairline bg-elevated px-3 text-[12.5px] font-medium text-ink transition-colors hover:border-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
      >
        {copied ? (
          <Check className="h-4 w-4 text-verified" aria-hidden="true" />
        ) : (
          <Copy className="h-4 w-4 text-amber" aria-hidden="true" />
        )}
        <span>{copied ? "Copied" : "Copy answer with citations"}</span>
      </button>

      {onExportSinglePdf && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onExportSinglePdf(result);
          }}
          aria-label="Export this answer as PDF"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-hairline bg-elevated px-3 text-[12.5px] font-medium text-ink transition-colors hover:border-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
        >
          <FileDown className="h-4 w-4 text-amber" aria-hidden="true" />
          <span>Export PDF</span>
        </button>
      )}

      {onFeedback && (
        <div
          className="inline-flex items-center gap-1"
          role="group"
          aria-label="Rate this answer"
        >
          <button
            type="button"
            aria-pressed={result.feedback === "up"}
            aria-label="Mark answer as helpful"
            onClick={(e) => {
              e.stopPropagation();
              onFeedback(
                result.query_id,
                result.feedback === "up" ? null : "up"
              );
            }}
            className={`inline-flex h-11 w-11 items-center justify-center rounded-md border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
              result.feedback === "up"
                ? "border-verified bg-verified-bg text-verified"
                : "border-hairline bg-elevated text-ink-secondary hover:border-verified hover:text-verified"
            }`}
          >
            <ThumbsUp className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-pressed={result.feedback === "down"}
            aria-label="Mark answer as not helpful"
            onClick={(e) => {
              e.stopPropagation();
              onFeedback(
                result.query_id,
                result.feedback === "down" ? null : "down"
              );
            }}
            className={`inline-flex h-11 w-11 items-center justify-center rounded-md border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
              result.feedback === "down"
                ? "border-unverified bg-unverified-bg text-unverified"
                : "border-hairline bg-elevated text-ink-secondary hover:border-unverified hover:text-unverified"
            }`}
          >
            <ThumbsDown className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

export function AnswerCard({
  result,
  isSelected,
  onSelect,
  onCitationClick,
  onOpenSplitDocs,
  onExportSinglePdf,
  onFeedback,
}: AnswerCardProps) {
  const [copied, setCopied] = useState(false);

  const verifiedCount = result.citations.filter((c) => c.verified).length;
  const totalCitations = result.citations.length;
  const isAbstain = result.abstained;
  const isUnverified = !isAbstain && result.verification_status === "unverified";
  const hasConflicts = result.conflicts.length > 0;
  const retrievedChunkIds = result.retrieved_chunks.map((c) => c.chunk_id);
  const knownChunkIds = new Set(retrievedChunkIds);

  const formattedTime = (() => {
    try {
      return new Date(result.timestamp).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  })();

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(formatCopyText(result));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted context; ignore silently
    }
  };

  /* -------------------------------------------------------------
     STATE 4: ABSTAIN (Sapphire — valid result, NOT an error)
     ------------------------------------------------------------- */
  if (isAbstain) {
    return (
      <div className="space-y-3">
        <div className="ml-auto max-w-[88%] rounded-lg border border-hairline bg-elevated px-4 py-2.5 text-[14.5px] leading-relaxed text-ink sm:max-w-[78%]">
          {result.question}
        </div>

        <article
          onClick={onSelect}
          aria-label={`Abstained answer for: ${result.question}`}
          className={`w-full rounded-lg border bg-abstain-bg px-5 py-4 text-left transition-colors ${
            isSelected
              ? "border-abstain ring-1 ring-abstain/30"
              : "cursor-pointer border-abstain-border hover:border-abstain/80"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-abstain-border/70 pb-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded border border-abstain/45 bg-canvas/50 px-2.5 py-1 text-[12px] font-semibold text-abstain">
                <Scale className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Abstain
              </span>
              <span className="text-[12.5px] text-ink-secondary">
                {result.abstain_reason === "low_similarity"
                  ? "Similarity below threshold"
                  : "No sufficient basis in excerpts"}
              </span>
            </div>
            {formattedTime && (
              <span className="font-mono text-[11.5px] tabular-nums text-ink-muted">
                {formattedTime}
              </span>
            )}
          </div>

          <div className="mt-4 flex items-start gap-3">
            <HelpCircle
              className="mt-0.5 h-6 w-6 shrink-0 text-abstain"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h3 className="font-serif text-[20px] font-semibold leading-snug text-ink">
                Insufficient evidence in the case file
              </h3>
              {result.model_note && (
                <p className="mt-2 text-[14.5px] leading-relaxed text-ink-secondary">
                  {result.model_note}
                </p>
              )}
            </div>
          </div>

          <WhyThisAnswerPanel
            result={result}
            onSelect={onSelect}
            onCitationClick={onCitationClick}
          />

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-abstain-border/70 pt-3 text-[12px] tabular-nums text-ink-muted">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                Top similarity:{" "}
                <strong className="font-mono text-ink-secondary">
                  {result.top_similarity.toFixed(3)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Threshold:{" "}
                <strong className="font-mono text-ink-secondary">
                  {result.threshold.toFixed(2)}
                </strong>
              </span>
            </div>
            <AnswerActionsBar
              result={result}
              copied={copied}
              onCopy={handleCopy}
              onExportSinglePdf={onExportSinglePdf}
              onFeedback={onFeedback}
            />
          </div>
        </article>
      </div>
    );
  }

  /* -------------------------------------------------------------
     STATES 1, 2 & 3: VERIFIED / CONFLICT / UNVERIFIED
     ------------------------------------------------------------- */
  return (
    <div className="space-y-3">
      <div className="ml-auto max-w-[88%] rounded-lg border border-hairline bg-elevated px-4 py-2.5 text-[14.5px] leading-relaxed text-ink sm:max-w-[78%]">
        {result.question}
      </div>

      <article
        onClick={onSelect}
        aria-label={`Answer for: ${result.question}`}
        className={`glow-card w-full rounded-lg border px-5 py-4 text-left transition-colors ${
          isUnverified
            ? isSelected
              ? "border-unverified ring-2 ring-unverified/25"
              : "cursor-pointer border-unverified-border hover:border-unverified"
            : isSelected
              ? "border-amber ring-2 ring-amber/20"
              : "cursor-pointer border-hairline hover:border-hairline-strong"
        }`}
      >
        {/* Header badges row */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-b pb-3 ${
            isUnverified ? "border-unverified-border" : "border-hairline"
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            {isUnverified ? (
              <span className="inline-flex items-center gap-1.5 rounded border border-unverified/50 bg-unverified-bg px-2.5 py-1 text-[12px] font-semibold text-unverified">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Unverified
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded border border-verified/50 bg-verified-bg px-2.5 py-1 text-[12px] font-semibold text-verified">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Verified
              </span>
            )}

            {hasConflicts && (
              <span className="inline-flex items-center gap-1.5 rounded border border-conflict/50 bg-conflict-bg px-2.5 py-1 text-[12px] font-semibold text-conflict">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Conflict ({result.conflicts.length})
              </span>
            )}

            <span className="inline-flex items-center rounded border border-hairline bg-elevated px-2.5 py-1 text-[12px] font-medium capitalize text-ink-secondary">
              Confidence: {result.confidence}
            </span>
          </div>

          {formattedTime && (
            <span className="font-mono text-[11.5px] tabular-nums text-ink-muted">
              {formattedTime}
            </span>
          )}
        </div>

        {/* Orange warning strip for Unverified state */}
        {isUnverified && (
          <div
            role="alert"
            className="mt-3.5 flex items-start gap-2.5 rounded-md border border-unverified-border bg-unverified-bg px-3.5 py-2.5 text-[13.5px] text-unverified"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">
                Quote could not be matched to source
              </p>
              <p className="mt-0.5 text-[12.5px] tabular-nums text-ink-secondary">
                {totalCitations === 0
                  ? "No verbatim citations were supplied."
                  : `${verifiedCount} of ${totalCitations} cited quotes verified verbatim. Check highlighted excerpts before relying on this lead.`}
              </p>
            </div>
          </div>
        )}

        {/* Main Answer Prose */}
        <p
          className={`mt-4 text-[15.5px] leading-[1.7] ${
            isUnverified ? "text-ink/75" : "text-ink"
          }`}
        >
          {renderLinkedAnswer(
            result.answer,
            result,
            knownChunkIds,
            onSelect,
            onCitationClick
          )}
        </p>

        {/* Clickable Citation Chips with Hover Tooltip */}
        {result.citations.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-medium text-ink-muted">
              Sources:
            </span>
            {result.citations.map((cit, idx) => {
              const preview = buildChipPreview(cit.chunk_id, result, cit.quote);
              return (
                <span
                  key={`${cit.chunk_id}-${idx}`}
                  className="group/chip relative inline-block"
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect();
                      onCitationClick(cit.chunk_id);
                    }}
                    aria-label={`Open citation ${cit.chunk_id} from ${preview.title}`}
                    className={`inline-flex min-h-[44px] items-center gap-1 rounded-md border px-3 font-mono text-[12px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                      cit.verified
                        ? "border-verified-border bg-verified-bg text-verified hover:border-verified"
                        : "border-unverified-border bg-unverified-bg text-unverified hover:border-unverified"
                    }`}
                  >
                    <span>[{cit.chunk_id}]</span>
                    {!cit.verified && (
                      <span className="font-sans text-[11px]">unverified</span>
                    )}
                  </button>
                  <CitationTooltip preview={preview} />
                </span>
              );
            })}
          </div>
        )}

        {/* STATE 2: CONFLICT — Side-by-side Version A / Version B Cards */}
        {hasConflicts && (
          <div className="mt-5 space-y-3 rounded-lg border border-conflict-border bg-conflict-bg p-3.5 sm:p-4">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-conflict">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Conflicting accounts detected</span>
            </div>

            <div className="space-y-3.5">
              {result.conflicts.map((conflict, idx) => {
                const pair = parseConflictPair(conflict);
                const leftSrc = pair.versionASources[0];
                const rightSrc = pair.versionBSources[0];
                let splitLeft: SplitDocRef | null = leftSrc
                  ? resolveDocRef(leftSrc, result)
                  : null;
                let splitRight: SplitDocRef | null = rightSrc
                  ? resolveDocRef(rightSrc, result)
                  : null;

                // Fallback to distinct cited/retrieved documents if conflict text omitted one side's ID
                if (!splitLeft || !splitRight || splitLeft.docId === splitRight.docId) {
                  const distinctDocIds = Array.from(
                    new Set(
                      [
                        ...pair.versionASources.map(parseDocId),
                        ...pair.versionBSources.map(parseDocId),
                        ...result.citations.map((c) => c.doc_id),
                        ...result.retrieved_chunks.map((c) => c.doc_id),
                      ].filter((id): id is string => Boolean(id))
                    )
                  );
                  if (distinctDocIds.length >= 2) {
                    const aId = splitLeft?.docId ?? distinctDocIds[0];
                    const bId =
                      splitRight && splitRight.docId !== aId
                        ? splitRight.docId
                        : distinctDocIds.find((id) => id !== aId) ?? distinctDocIds[1];
                    splitLeft = splitLeft ?? resolveDocRef(aId, result);
                    splitRight = resolveDocRef(bId, result);
                  } else {
                    splitLeft = null;
                    splitRight = null;
                  }
                }

                return (
                  <div key={idx} className="space-y-2.5">
                    {pair.topic && (
                      <p className="text-[12.5px] font-semibold text-ink">
                        {pair.topic}
                      </p>
                    )}
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                      {/* Version A */}
                      <div className="flex flex-col justify-between rounded-md border border-conflict-border bg-surface p-3 shadow-sm">
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5">
                            <span className="text-[12px] font-semibold text-conflict">
                              Version A
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {pair.versionASources.map((src) => (
                                <SourceChipButton
                                  key={src}
                                  sourceId={src}
                                  result={result}
                                  retrievedChunkIds={retrievedChunkIds}
                                  onSelect={onSelect}
                                  onCitationClick={onCitationClick}
                                />
                              ))}
                            </div>
                          </div>
                          <p className="mt-1 text-[13.5px] leading-relaxed text-ink-secondary">
                            {pair.versionAText}
                          </p>
                        </div>
                      </div>

                      {/* Version B */}
                      <div className="flex flex-col justify-between rounded-md border border-conflict-border bg-surface p-3 shadow-sm">
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5">
                            <span className="text-[12px] font-semibold text-conflict">
                              Version B
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {pair.versionBSources.map((src) => (
                                <SourceChipButton
                                  key={src}
                                  sourceId={src}
                                  result={result}
                                  retrievedChunkIds={retrievedChunkIds}
                                  onSelect={onSelect}
                                  onCitationClick={onCitationClick}
                                />
                              ))}
                            </div>
                          </div>
                          <p className="mt-1 text-[13.5px] leading-relaxed text-ink-secondary">
                            {pair.versionBText}
                          </p>
                        </div>
                      </div>
                    </div>

                    {onOpenSplitDocs && splitLeft && splitRight && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenSplitDocs(splitLeft!, splitRight!, pair.topic);
                          }}
                          aria-label={`Show both conflicting documents ${splitLeft.docId} and ${splitRight.docId} side by side`}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-conflict bg-surface px-3.5 text-[12.5px] font-semibold text-conflict shadow-sm transition-colors hover:bg-conflict hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                        >
                          <Columns2 className="h-4 w-4" aria-hidden="true" />
                          Show both in documents
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <p className="border-t border-conflict-border/70 pt-2.5 text-[12.5px] font-medium text-conflict">
              Documents disagree — neither version is selected as fact. Inspect
              both source chunks directly.
            </p>
          </div>
        )}

        {/* Collapsible Why This Answer? Panel */}
        <WhyThisAnswerPanel
          result={result}
          onSelect={onSelect}
          onCitationClick={onCitationClick}
        />

        {/* Footer metadata & Actions */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3 text-[12px] tabular-nums text-ink-muted">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              Top similarity:{" "}
              <strong className="font-mono text-ink-secondary">
                {result.top_similarity.toFixed(3)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Threshold:{" "}
              <strong className="font-mono text-ink-secondary">
                {result.threshold.toFixed(2)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {verifiedCount}/{totalCitations} matched
            </span>
          </div>

          <AnswerActionsBar
            result={result}
            copied={copied}
            onCopy={handleCopy}
            onExportSinglePdf={onExportSinglePdf}
            onFeedback={onFeedback}
          />
        </div>
      </article>
    </div>
  );
}
