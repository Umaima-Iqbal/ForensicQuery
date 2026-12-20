import { Fragment, useEffect, useRef } from "react";

export interface TextSpan {
  start: number;
  end: number;
  kind?: "quote" | "entity";
}

interface TextSegment {
  text: string;
  kind: "plain" | "quote" | "entity";
}

/**
 * Finds the exact verbatim quote span inside text while tolerating whitespace differences.
 */
export function findFlexibleQuoteSpan(
  text: string,
  quote: string
): { start: number; end: number } | null {
  const trimmed = quote.trim();
  if (!trimmed) return null;

  const directIdx = text.indexOf(trimmed);
  if (directIdx !== -1) {
    return { start: directIdx, end: directIdx + trimmed.length };
  }

  let normText = "";
  const indexMap: number[] = [];
  let inWhitespace = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      if (!inWhitespace && normText.length > 0) {
        normText += " ";
        indexMap.push(i);
        inWhitespace = true;
      }
    } else {
      normText += ch;
      indexMap.push(i);
      inWhitespace = false;
    }
  }

  const normQuote = trimmed.replace(/\s+/g, " ");
  const foundIdx = normText.indexOf(normQuote);
  if (foundIdx === -1) return null;

  const start = indexMap[foundIdx];
  const lastCharIdx = indexMap[foundIdx + normQuote.length - 1];
  return { start, end: lastCharIdx + 1 };
}

/**
 * Finds all case-insensitive occurrences of an entity term inside text.
 */
export function findEntitySpans(
  text: string,
  entity: string | null | undefined
): TextSpan[] {
  if (!entity || !entity.trim()) return [];
  const needle = entity.trim().toLowerCase();
  const hay = text.toLowerCase();
  const spans: TextSpan[] = [];
  let from = 0;
  while (from <= hay.length - needle.length) {
    const idx = hay.indexOf(needle, from);
    if (idx === -1) break;
    spans.push({ start: idx, end: idx + needle.length, kind: "entity" });
    from = idx + needle.length;
  }
  return spans;
}

export function splitTextBySpans(
  text: string,
  spans: TextSpan[]
): TextSegment[] {
  if (spans.length === 0) {
    return [{ text, kind: "plain" }];
  }

  const valid = spans
    .filter((s) => s.start >= 0 && s.end > s.start && s.end <= text.length)
    .sort((a, b) => a.start - b.start || (a.kind === "quote" ? -1 : 1));

  if (valid.length === 0) {
    return [{ text, kind: "plain" }];
  }

  // Build per-character priority (quote beats entity) cleanly for overlapping highlights.
  const quoteSpans = valid.filter((s) => (s.kind ?? "quote") === "quote");
  const entitySpans = valid.filter((s) => s.kind === "entity");

  if (entitySpans.length === 0) {
    const merged: TextSpan[] = [{ ...quoteSpans[0], kind: "quote" }];
    for (let i = 1; i < quoteSpans.length; i++) {
      const prev = merged[merged.length - 1];
      const curr = quoteSpans[i];
      if (curr.start <= prev.end) {
        prev.end = Math.max(prev.end, curr.end);
      } else {
        merged.push({ ...curr, kind: "quote" });
      }
    }
    const segments: TextSegment[] = [];
    let cursor = 0;
    for (const span of merged) {
      if (span.start > cursor) {
        segments.push({ text: text.slice(cursor, span.start), kind: "plain" });
      }
      segments.push({ text: text.slice(span.start, span.end), kind: "quote" });
      cursor = span.end;
    }
    if (cursor < text.length) {
      segments.push({ text: text.slice(cursor), kind: "plain" });
    }
    return segments;
  }

  const priority = new Uint8Array(text.length);
  for (const s of entitySpans) {
    for (let i = s.start; i < s.end; i++) priority[i] = 1;
  }
  for (const s of quoteSpans) {
    for (let i = s.start; i < s.end; i++) priority[i] = 2;
  }

  const segments: TextSegment[] = [];
  let segStart = 0;
  for (let i = 1; i <= text.length; i++) {
    if (i === text.length || priority[i] !== priority[segStart]) {
      const p = priority[segStart];
      segments.push({
        text: text.slice(segStart, i),
        kind: p === 2 ? "quote" : p === 1 ? "entity" : "plain",
      });
      segStart = i;
    }
  }
  return segments;
}

export function HighlightedText({
  text,
  spans,
  entitySpans = [],
  quoteClassName = "rounded-[2px] bg-highlight px-0.5 font-mono text-[0.94em] font-medium text-[#0B1120]",
  entityClassName = "rounded-[2px] bg-amber/15 px-0.5 font-medium text-amber ring-1 ring-amber/30",
}: {
  text: string;
  spans: TextSpan[];
  entitySpans?: TextSpan[];
  quoteClassName?: string;
  entityClassName?: string;
}) {
  const combined: TextSpan[] = [
    ...spans.map((s) => ({ ...s, kind: "quote" as const })),
    ...entitySpans.map((s) => ({ ...s, kind: "entity" as const })),
  ];
  const segments = splitTextBySpans(text, combined);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.kind === "quote" ? (
          <mark key={idx} className={quoteClassName}>
            {seg.text}
          </mark>
        ) : seg.kind === "entity" ? (
          <mark key={idx} className={entityClassName}>
            {seg.text}
          </mark>
        ) : (
          <Fragment key={idx}>{seg.text}</Fragment>
        )
      )}
    </>
  );
}

interface CsvLogTableProps {
  text: string;
  spans?: TextSpan[];
  entitySpans?: TextSpan[];
  scrollToHighlight?: boolean;
}

/**
 * Renders CSV-style log chunks inside their own horizontally scrollable container
 * so tables never cause horizontal overflow on mobile viewports.
 */
export function CsvLogTable({
  text,
  spans = [],
  entitySpans = [],
  scrollToHighlight = false,
}: CsvLogTableProps) {
  const firstHighlightedRowRef = useRef<HTMLTableRowElement | null>(null);

  const lines = text.split("\n");
  const lineInfos: Array<{ line: string; start: number; end: number }> = [];
  let offset = 0;
  for (const line of lines) {
    const start = offset;
    const end = offset + line.length;
    lineInfos.push({ line, start, end });
    offset = end + 1;
  }

  const nonEmpty = lineInfos.filter((item) => item.line.trim().length > 0);
  const headerInfo = nonEmpty[0];
  const headerCols = headerInfo ? headerInfo.line.split(",") : [];
  const dataRows = nonEmpty.slice(1);

  const rowOverlapsQuote = (start: number, end: number) =>
    spans.some((s) => s.start < end && s.end > start);
  const rowOverlapsEntity = (start: number, end: number) =>
    entitySpans.some((s) => s.start < end && s.end > start);

  useEffect(() => {
    if (!scrollToHighlight || !firstHighlightedRowRef.current) return;
    const timer = window.setTimeout(() => {
      firstHighlightedRowRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [scrollToHighlight, spans.length, entitySpans.length]);

  if (nonEmpty.length === 0) return null;

  let assignedRef = false;

  return (
    <div className="scroll-pane w-full overflow-x-auto rounded-md border border-hairline bg-canvas">
      <table className="w-max min-w-full border-collapse font-mono text-[11.5px] leading-snug tabular-nums">
        <thead>
          <tr className="border-b border-hairline bg-surface text-left text-ink-muted">
            {headerCols.map((col, idx) => (
              <th
                key={idx}
                className="px-2.5 py-2 font-medium whitespace-nowrap"
              >
                {col.trim()}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline/70">
          {dataRows.map((row, rowIdx) => {
            const cols = row.line.split(",");
            const quoteRow = rowOverlapsQuote(row.start, row.end);
            const entityRow = !quoteRow && rowOverlapsEntity(row.start, row.end);
            const shouldAttachRef =
              !assignedRef && (quoteRow || entityRow);
            if (shouldAttachRef) assignedRef = true;

            return (
              <tr
                key={rowIdx}
                ref={shouldAttachRef ? firstHighlightedRowRef : undefined}
                data-highlighted={quoteRow ? "quote" : entityRow ? "entity" : undefined}
                className={
                  quoteRow
                    ? "bg-highlight/80 text-[#0B1120] ring-1 ring-inset ring-amber/40"
                    : entityRow
                      ? "bg-amber/12 text-ink"
                      : "text-ink-secondary hover:bg-surface/60"
                }
              >
                {cols.map((cell, cellIdx) => {
                  const trimmed = cell.trim();
                  const isAlert =
                    trimmed.includes("ALERT") || trimmed.includes("USB_WRITE");
                  return (
                    <td
                      key={cellIdx}
                      className={`px-2.5 py-1.5 whitespace-nowrap ${
                        quoteRow
                          ? "font-semibold text-[#0B1120]"
                          : entityRow
                            ? "font-medium text-ink"
                            : isAlert
                              ? "font-semibold text-unverified"
                              : ""
                      }`}
                    >
                      {(quoteRow || entityRow) && cellIdx === 0 ? (
                        <span
                          className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle ${
                            quoteRow ? "bg-amber" : "bg-[#0D9488]"
                          }`}
                          aria-hidden="true"
                        />
                      ) : null}
                      {trimmed}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function isCsvLogChunk(docType: string, text: string): boolean {
  const lower = docType.toLowerCase();
  if (lower.includes("access log") || lower.includes("badge-entry log")) {
    return true;
  }
  const lines = text.split("\n").filter((l) => l.trim().length > 0);
  return (
    lines.length >= 3 &&
    lines[0].split(",").length >= 4 &&
    lines[1].split(",").length >= 4
  );
}
