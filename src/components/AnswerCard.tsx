import { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  HelpCircle,
  Scale,
} from "lucide-react";
import type { QueryResultPayload } from "../types";

interface AnswerCardProps {
  result: QueryResultPayload;
  isSelected: boolean;
  onSelect: () => void;
  onCitationClick: (chunkId: string) => void;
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

function extractSources(text: string): string[] {
  const matches = text.match(DOC_REF_REGEX) ?? [];
  return Array.from(new Set(matches));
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

  // Fallback: split on sentence boundary if two sentences exist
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

function renderLinkedAnswer(
  text: string,
  knownChunkIds: Set<string>,
  onSelect: () => void,
  onCitationClick: (chunkId: string) => void
) {
  const parts = text.split(CHUNK_ID_REGEX);
  return parts.map((part, idx) => {
    if (knownChunkIds.has(part)) {
      return (
        <button
          key={idx}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
            onCitationClick(part);
          }}
          className="mx-0.5 inline-flex items-center rounded border border-amber/40 bg-amber/12 px-1.5 py-0.5 align-baseline font-mono text-[12.5px] font-medium text-amber transition-colors hover:bg-amber/22 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
        >
          [{part}]
        </button>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function formatCopyText(result: QueryResultPayload): string {
  const lines: string[] = [
    `Question: ${result.question}`,
    `Status: ${result.verification_status.toUpperCase()} | Confidence: ${result.confidence} | Top similarity: ${result.top_similarity.toFixed(3)}`,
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
  retrievedChunkIds,
  onSelect,
  onCitationClick,
}: {
  sourceId: string;
  retrievedChunkIds: string[];
  onSelect: () => void;
  onCitationClick: (chunkId: string) => void;
}) {
  // Resolve DOC03 -> DOC03-C01 if exact chunk ID wasn't included
  const targetChunkId = retrievedChunkIds.includes(sourceId)
    ? sourceId
    : retrievedChunkIds.find((id) => id.startsWith(sourceId)) ?? sourceId;

  const isClickable = retrievedChunkIds.includes(targetChunkId);

  return (
    <button
      type="button"
      disabled={!isClickable}
      onClick={(e) => {
        e.stopPropagation();
        if (!isClickable) return;
        onSelect();
        onCitationClick(targetChunkId);
      }}
      className="inline-flex min-h-[44px] items-center rounded border border-conflict/40 bg-conflict-bg px-2.5 font-mono text-[11.5px] font-medium text-conflict transition-colors hover:border-conflict hover:bg-conflict/20 disabled:cursor-default disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
    >
      [{sourceId}]
    </button>
  );
}

export function AnswerCard({
  result,
  isSelected,
  onSelect,
  onCitationClick,
}: AnswerCardProps) {
  const [copied, setCopied] = useState(false);
  const [showClosestExcerpts, setShowClosestExcerpts] = useState(false);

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
     STATE 4: ABSTAIN (Blue-grey — valid result, NOT an error)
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
              : "border-abstain-border hover:border-abstain/80 cursor-pointer"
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
              <span className="font-mono text-[11.5px] text-ink-muted tabular-nums">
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

          {/* Collapsible Closest Excerpts Retrieved list */}
          {result.retrieved_chunks.length > 0 && (
            <div className="mt-4 border-t border-abstain-border/70 pt-3">
              <button
                type="button"
                aria-expanded={showClosestExcerpts}
                onClick={(e) => {
                  e.stopPropagation();
                  setShowClosestExcerpts((prev) => !prev);
                }}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-md border border-abstain-border/80 bg-surface/80 px-3.5 text-[13px] font-medium text-ink transition-colors hover:border-abstain focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
              >
                <span>
                  Closest excerpts retrieved ({result.retrieved_chunks.length})
                </span>
                {showClosestExcerpts ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-abstain" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-abstain" aria-hidden="true" />
                )}
              </button>

              {showClosestExcerpts && (
                <ul className="mt-2.5 space-y-2">
                  {result.retrieved_chunks.map((chunk) => (
                    <li
                      key={chunk.chunk_id}
                      className="rounded-md border border-hairline bg-surface px-3.5 py-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelect();
                            onCitationClick(chunk.chunk_id);
                          }}
                          className="font-mono text-[12px] font-medium text-amber underline-offset-2 hover:underline"
                        >
                          [{chunk.chunk_id}]
                        </button>
                        <span className="font-mono text-[11.5px] text-abstain tabular-nums">
                          sim {chunk.similarity.toFixed(3)}
                        </span>
                      </div>
                      <p className="mt-1 text-[12.5px] font-medium text-ink">
                        {chunk.doc_title}
                      </p>
                      <p className="mt-1 line-clamp-2 font-mono text-[11.5px] leading-relaxed text-ink-muted">
                        {chunk.text}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-abstain-border/70 pt-3 text-[12px] text-ink-muted tabular-nums">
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
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 text-[12.5px] font-medium text-ink-secondary transition-colors hover:border-amber hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
            >
              {copied ? (
                <Check className="h-4 w-4 text-verified" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{copied ? "Copied" : "Copy answer with citations"}</span>
            </button>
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
              : "border-unverified-border hover:border-unverified cursor-pointer"
            : isSelected
              ? "border-amber ring-2 ring-amber/20"
              : "border-hairline hover:border-hairline-strong cursor-pointer"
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
            <span className="font-mono text-[11.5px] text-ink-muted tabular-nums">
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
              <p className="mt-0.5 text-[12.5px] text-ink-secondary tabular-nums">
                {totalCitations === 0
                  ? "No verbatim citations were supplied."
                  : `${verifiedCount} of ${totalCitations} cited quotes verified verbatim. Check highlighted excerpts before relying on this lead.`}
              </p>
            </div>
          </div>
        )}

        {/* Main Answer Prose (slightly dimmed when Unverified) */}
        <p
          className={`mt-4 text-[15.5px] leading-[1.7] ${
            isUnverified ? "text-ink/75" : "text-ink"
          }`}
        >
          {renderLinkedAnswer(
            result.answer,
            knownChunkIds,
            onSelect,
            onCitationClick
          )}
        </p>

        {/* Clickable Citation Chips */}
        {result.citations.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-medium text-ink-muted">
              Sources:
            </span>
            {result.citations.map((cit, idx) => (
              <button
                key={`${cit.chunk_id}-${idx}`}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect();
                  onCitationClick(cit.chunk_id);
                }}
                className={`inline-flex min-h-[44px] items-center gap-1 rounded-md border px-3 font-mono text-[12px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                  cit.verified
                    ? "border-verified-border bg-verified-bg text-verified hover:border-verified"
                    : "border-unverified-border bg-unverified-bg text-unverified hover:border-unverified"
                }`}
              >
                <span>[{cit.chunk_id}]</span>
                {!cit.verified && <span className="font-sans text-[11px]">unverified</span>}
              </button>
            ))}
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
                return (
                  <div key={idx} className="space-y-2">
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

        {/* Footer metadata & Copy button */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3 text-[12px] text-ink-muted tabular-nums">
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

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-hairline bg-elevated px-3.5 text-[12.5px] font-medium text-ink transition-colors hover:border-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            {copied ? (
              <Check className="h-4 w-4 text-verified" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4 text-amber" aria-hidden="true" />
            )}
            <span>{copied ? "Copied" : "Copy answer with citations"}</span>
          </button>
        </div>
      </article>
    </div>
  );
}
