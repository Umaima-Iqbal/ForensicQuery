import { Fragment } from "react";

interface TextSpan {
  start: number;
  end: number;
}

interface TextSegment {
  text: string;
  highlighted: boolean;
}

export function splitTextBySpans(
  text: string,
  spans: TextSpan[]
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

  const merged: TextSpan[] = [{ ...valid[0] }];
  for (let i = 1; i < valid.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = valid[i];
    if (curr.start <= prev.end) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ ...curr });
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

export function HighlightedText({
  text,
  spans,
  quoteClassName = "rounded-[2px] bg-highlight px-0.5 font-mono text-[0.94em] font-medium text-[#0B1120]",
}: {
  text: string;
  spans: TextSpan[];
  quoteClassName?: string;
}) {
  const segments = splitTextBySpans(text, spans);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.highlighted ? (
          <mark key={idx} className={quoteClassName}>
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
}

/**
 * Renders CSV-style log chunks inside their own horizontally scrollable container
 * so tables never cause horizontal overflow on mobile viewports.
 */
export function CsvLogTable({ text, spans = [] }: CsvLogTableProps) {
  const lines = text.split("\n");
  // Compute character offsets for every line in the original chunk string so quote spans align cleanly
  const lineInfos: Array<{ line: string; start: number; end: number }> = [];
  let offset = 0;
  for (const line of lines) {
    const start = offset;
    const end = offset + line.length;
    lineInfos.push({ line, start, end });
    offset = end + 1;
  }

  const nonEmpty = lineInfos.filter((item) => item.line.trim().length > 0);
  if (nonEmpty.length === 0) return null;

  const headerInfo = nonEmpty[0];
  const headerCols = headerInfo.line.split(",");
  const dataRows = nonEmpty.slice(1);

  const rowOverlapsHighlight = (start: number, end: number) =>
    spans.some((s) => s.start < end && s.end > start);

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
            const highlightedRow = rowOverlapsHighlight(row.start, row.end);
            return (
              <tr
                key={rowIdx}
                className={
                  highlightedRow
                    ? "bg-amber/15 text-ink"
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
                        highlightedRow
                          ? "text-ink font-medium"
                          : isAlert
                            ? "text-unverified font-semibold"
                            : ""
                      }`}
                    >
                      {highlightedRow && cellIdx === 0 ? (
                        <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-amber align-middle" aria-hidden="true" />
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
  return lines.length >= 3 && lines[0].split(",").length >= 4 && lines[1].split(",").length >= 4;
}
