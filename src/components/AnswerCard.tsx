import {
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  ShieldX,
} from "lucide-react";
import type { QueryResultPayload } from "../types";

interface AnswerCardProps {
  result: QueryResultPayload;
  isSelected: boolean;
  onSelect: () => void;
  onCitationClick: (chunkId: string) => void;
}

const CHUNK_ID_REGEX = /(DOC-\d{2}-C\d{2})/g;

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
          className="inline font-mono text-[13px] font-medium text-navy underline decoration-1 underline-offset-2 hover:text-navy-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-navy"
        >
          {part}
        </button>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function AnswerCard({
  result,
  isSelected,
  onSelect,
  onCitationClick,
}: AnswerCardProps) {
  const verifiedCount = result.citations.filter((c) => c.verified).length;
  const totalCitations = result.citations.length;
  const hasUnverified = result.verification_status === "unverified";
  const isAbstain = result.abstained;
  const knownChunkIds = new Set(
    result.retrieved_chunks.map((c) => c.chunk_id)
  );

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

  if (isAbstain) {
    return (
      <div className="space-y-3">
        <div className="ml-auto max-w-[85%] rounded-lg border border-hairline bg-subtle px-4 py-2.5 text-[14px] leading-relaxed text-ink sm:max-w-[78%]">
          {result.question}
        </div>

        <article
          onClick={onSelect}
          aria-label={`Abstained answer for: ${result.question}`}
          className={`w-full rounded-lg border bg-[#FFFBEB] px-5 py-4 text-left transition-colors duration-150 ${
            isSelected
              ? "border-[#B45309] ring-1 ring-[#B45309]/25"
              : "border-[#FCD34D] hover:border-[#D97706] cursor-pointer"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#FDE68A] pb-2.5">
            <div className="flex items-center gap-2 text-[#92400E]">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="font-mono text-[12px] font-semibold tracking-wide">
                ABSTAIN
              </span>
              <span aria-hidden="true" className="text-[#D97706]">
                ·
              </span>
              <span className="text-[12px] font-medium">
                {result.abstain_reason === "low_similarity"
                  ? "Below similarity threshold"
                  : "No sufficient basis"}
              </span>
            </div>
            {formattedTime && (
              <span className="font-mono text-[11px] text-[#92400E]/80 tabular-nums">
                {formattedTime}
              </span>
            )}
          </div>

          <h3 className="mt-3 font-serif text-[18px] font-semibold leading-snug text-[#451A03]">
            Insufficient evidence in the case file.
          </h3>

          {result.model_note && (
            <p className="mt-2 text-[14px] leading-relaxed text-[#78350F]">
              {result.model_note}
            </p>
          )}

          {result.conflicts.length > 0 && (
            <div className="mt-3.5 rounded-md border border-[#FED7AA] bg-[#FFF7ED] px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#9A3412]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Conflicts noted in retrieved records</span>
              </div>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-[#7C2D12]">
                {result.conflicts.map((conflict, idx) => (
                  <li key={idx}>{conflict}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-[#FDE68A] pt-2.5 text-[12px] text-[#92400E] tabular-nums">
            <span>
              Top similarity:{" "}
              <strong className="font-mono font-semibold">
                {result.top_similarity.toFixed(3)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Threshold:{" "}
              <strong className="font-mono font-semibold">
                {result.threshold.toFixed(2)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Confidence: <strong className="font-medium capitalize">{result.confidence}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="underline-offset-2 hover:underline">
              {isSelected ? "Showing in Evidence panel" : "Inspect top 5 chunks"}
            </span>
          </div>
        </article>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="ml-auto max-w-[85%] rounded-lg border border-hairline bg-subtle px-4 py-2.5 text-[14px] leading-relaxed text-ink sm:max-w-[78%]">
        {result.question}
      </div>

      <article
        onClick={onSelect}
        aria-label={`Answer for: ${result.question}`}
        className={`w-full rounded-lg border bg-paper px-5 py-4 text-left transition-colors duration-150 ${
          hasUnverified
            ? isSelected
              ? "border-[#B91C1C] ring-1 ring-[#B91C1C]/20"
              : "border-[#FCA5A5] hover:border-[#DC2626] cursor-pointer"
            : isSelected
              ? "border-navy ring-1 ring-navy/20"
              : "border-hairline hover:border-[#BDB8AC] cursor-pointer"
        }`}
      >
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-b pb-2.5 ${
            hasUnverified ? "border-[#FECACA]" : "border-hairline"
          }`}
        >
          {hasUnverified ? (
            <div className="flex items-center gap-2 text-[#991B1B]">
              <ShieldX className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="text-[12.5px] font-semibold">
                Unverified answer
              </span>
              <span aria-hidden="true" className="text-[#DC2626]">
                ·
              </span>
              <span className="font-mono text-[11.5px] tabular-nums">
                {totalCitations === 0
                  ? "0 citations provided"
                  : `${verifiedCount}/${totalCitations} quotes matched`}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-[#166534]">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="text-[12.5px] font-semibold">
                Quotes verified
              </span>
              <span aria-hidden="true" className="text-[#16A34A]">
                ·
              </span>
              <span className="font-mono text-[11.5px] tabular-nums">
                {verifiedCount}/{totalCitations} matched verbatim
              </span>
            </div>
          )}

          {formattedTime && (
            <span className="font-mono text-[11px] text-ink-muted tabular-nums">
              {formattedTime}
            </span>
          )}
        </div>

        <p className="mt-3.5 text-[15px] leading-[1.68] text-ink">
          {renderLinkedAnswer(
            result.answer,
            knownChunkIds,
            onSelect,
            onCitationClick
          )}
        </p>

        {result.citations.length > 0 && (
          <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px]">
            <span className="text-ink-muted">Citations:</span>
            {result.citations.map((cit, idx) => (
              <button
                key={`${cit.chunk_id}-${idx}`}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect();
                  onCitationClick(cit.chunk_id);
                }}
                className={`font-mono text-[12px] underline decoration-1 underline-offset-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-navy ${
                  cit.verified
                    ? "text-navy hover:text-navy-hover"
                    : "text-[#991B1B] hover:text-[#7F1D1D]"
                }`}
              >
                [{cit.chunk_id}]{cit.verified ? "" : " (unverified)"}
              </button>
            ))}
          </div>
        )}

        {result.conflicts.length > 0 && (
          <div className="mt-4 rounded-md border border-[#FED7AA] bg-[#FFF7ED] px-3.5 py-2.5">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#9A3412]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {result.conflicts.length}{" "}
                {result.conflicts.length === 1 ? "Conflict" : "Conflicts"} detected
                in case records
              </span>
            </div>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[13.5px] leading-relaxed text-[#7C2D12]">
              {result.conflicts.map((conflict, idx) => (
                <li key={idx}>{conflict}</li>
              ))}
            </ul>
          </div>
        )}

        {hasUnverified && (
          <p className="mt-3 text-[12.5px] leading-relaxed text-[#991B1B]">
            One or more cited quotes could not be matched verbatim against the
            retrieved chunks. Treat this response as unverified and review the
            Evidence panel directly.
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-hairline pt-2.5 text-[12px] text-ink-muted tabular-nums">
          <span>
            Confidence:{" "}
            <strong className="font-semibold capitalize text-ink-secondary">
              {result.confidence}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Top similarity:{" "}
            <strong className="font-mono font-medium text-ink-secondary">
              {result.top_similarity.toFixed(3)}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Threshold:{" "}
            <strong className="font-mono font-medium text-ink-secondary">
              {result.threshold.toFixed(2)}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {isSelected ? "Active in Evidence panel" : "Click to inspect evidence"}
          </span>
        </div>
      </article>
    </div>
  );
}
