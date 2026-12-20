import { jsPDF } from "jspdf";
import type { CasePayload, QueryResultPayload } from "../types";

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

const COLORS = {
  indigo: { r: 67, g: 56, b: 202 } as RgbColor,
  teal: { r: 13, g: 148, b: 136 } as RgbColor,
  ink: { r: 15, g: 23, b: 42 } as RgbColor,
  inkSecondary: { r: 51, g: 65, b: 85 } as RgbColor,
  inkMuted: { r: 82, g: 96, b: 122 } as RgbColor,
  border: { r: 215, g: 224, b: 244 } as RgbColor,
  surface: { r: 247, g: 249, b: 255 } as RgbColor,
  white: { r: 255, g: 255, b: 255 } as RgbColor,
  verifiedText: { r: 4, g: 120, b: 87 } as RgbColor,
  verifiedBg: { r: 236, g: 253, b: 245 } as RgbColor,
  verifiedBorder: { r: 110, g: 231, b: 183 } as RgbColor,
  unverifiedText: { r: 194, g: 65, b: 12 } as RgbColor,
  unverifiedBg: { r: 255, g: 247, b: 237 } as RgbColor,
  unverifiedBorder: { r: 253, g: 186, b: 116 } as RgbColor,
  conflictText: { r: 109, g: 40, b: 217 } as RgbColor,
  conflictBg: { r: 245, g: 243, b: 255 } as RgbColor,
  conflictBorder: { r: 196, g: 181, b: 253 } as RgbColor,
  abstainText: { r: 29, g: 78, b: 216 } as RgbColor,
  abstainBg: { r: 239, g: 246, b: 255 } as RgbColor,
  abstainBorder: { r: 147, g: 197, b: 253 } as RgbColor,
  highlight: { r: 254, g: 240, b: 138 } as RgbColor,
};

function setText(doc: jsPDF, c: RgbColor) {
  doc.setTextColor(c.r, c.g, c.b);
}
function setFill(doc: jsPDF, c: RgbColor) {
  doc.setFillColor(c.r, c.g, c.b);
}
function setDraw(doc: jsPDF, c: RgbColor) {
  doc.setDrawColor(c.r, c.g, c.b);
}

/**
 * jsPDF built-in Helvetica / Courier only supports WinAnsi ASCII/Latin-1 cleanly.
 * Normalize curly quotes, dashes, and unsupported symbols so text never corrupts.
 */
function sanitizePdfText(raw: string): string {
  return raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u2192/g, "->")
    .replace(/\u00B7/g, "|")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, " ");
}

function getStatusColors(status: QueryResultPayload["verification_status"]) {
  if (status === "verified") {
    return {
      label: "VERIFIED",
      text: COLORS.verifiedText,
      bg: COLORS.verifiedBg,
      border: COLORS.verifiedBorder,
    };
  }
  if (status === "unverified") {
    return {
      label: "UNVERIFIED",
      text: COLORS.unverifiedText,
      bg: COLORS.unverifiedBg,
      border: COLORS.unverifiedBorder,
    };
  }
  return {
    label: "ABSTAIN",
    text: COLORS.abstainText,
    bg: COLORS.abstainBg,
    border: COLORS.abstainBorder,
  };
}

export function exportInvestigationPdf(
  caseData: CasePayload | null,
  results: QueryResultPayload[]
): void {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "pt",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 42;
  const contentWidth = pageWidth - margin * 2;
  const footerReserve = 42;
  let y = 0;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - footerReserve) {
      doc.addPage();
      y = margin;
    }
  };

  // --- Header Band (Page 1) ---
  setFill(doc, COLORS.indigo);
  doc.rect(0, 0, pageWidth, 86, "F");
  // Subtle teal luminous accent strip right beneath header band
  setFill(doc, COLORS.teal);
  doc.rect(0, 86, pageWidth, 4, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(22);
  setText(doc, COLORS.white);
  doc.text("ForensicQuery", margin, 38);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.setTextColor(224, 231, 255);
  doc.text("Investigation Thread & Citation Report", margin, 57);

  const exportedAt = new Date().toLocaleString();
  doc.setFontSize(9);
  doc.text(
    sanitizePdfText(`Exported: ${exportedAt}`),
    pageWidth - margin,
    38,
    { align: "right" }
  );
  if (caseData) {
    doc.text(
      sanitizePdfText(`Case ID: ${caseData.case_id}`),
      pageWidth - margin,
      54,
      { align: "right" }
    );
  }

  y = 108;

  // --- Permanent Disclaimer Strip ---
  setFill(doc, COLORS.highlight);
  setDraw(doc, { r: 234, g: 179, b: 8 });
  doc.roundedRect(margin, y, contentWidth, 24, 4, 4, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  setText(doc, COLORS.ink);
  doc.text(
    "Fictional data. AI output is a lead, not proof.",
    pageWidth / 2,
    y + 15.5,
    { align: "center" }
  );
  y += 38;

  // --- Case Metadata & Summary Counts ---
  if (caseData) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    setText(doc, COLORS.ink);
    doc.text(sanitizePdfText(caseData.case_title), margin, y);
    y += 16;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    setText(doc, COLORS.inkSecondary);
    const subtitleLines = doc.splitTextToSize(
      sanitizePdfText(caseData.case_subtitle),
      contentWidth
    );
    doc.text(subtitleLines, margin, y);
    y += subtitleLines.length * 13 + 10;
  }

  const verifiedCount = results.filter(
    (r) => !r.abstained && r.verification_status === "verified"
  ).length;
  const unverifiedCount = results.filter(
    (r) => !r.abstained && r.verification_status === "unverified"
  ).length;
  const abstainCount = results.filter((r) => r.abstained).length;
  const conflictQueries = results.filter((r) => r.conflicts.length > 0).length;

  const statBoxes = [
    {
      label: "Questions",
      value: String(results.length),
      bg: COLORS.surface,
      border: COLORS.border,
      text: COLORS.indigo,
    },
    {
      label: "Verified",
      value: String(verifiedCount),
      bg: COLORS.verifiedBg,
      border: COLORS.verifiedBorder,
      text: COLORS.verifiedText,
    },
    {
      label: "With Conflicts",
      value: String(conflictQueries),
      bg: COLORS.conflictBg,
      border: COLORS.conflictBorder,
      text: COLORS.conflictText,
    },
    {
      label: "Unverified",
      value: String(unverifiedCount),
      bg: COLORS.unverifiedBg,
      border: COLORS.unverifiedBorder,
      text: COLORS.unverifiedText,
    },
    {
      label: "Abstained",
      value: String(abstainCount),
      bg: COLORS.abstainBg,
      border: COLORS.abstainBorder,
      text: COLORS.abstainText,
    },
  ];

  const gap = 8;
  const boxWidth = (contentWidth - gap * (statBoxes.length - 1)) / statBoxes.length;
  statBoxes.forEach((box, idx) => {
    const x = margin + idx * (boxWidth + gap);
    setFill(doc, box.bg);
    setDraw(doc, box.border);
    doc.roundedRect(x, y, boxWidth, 44, 5, 5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    setText(doc, box.text);
    doc.text(box.value, x + boxWidth / 2, y + 21, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    setText(doc, COLORS.inkMuted);
    doc.text(box.label, x + boxWidth / 2, y + 35, { align: "center" });
  });
  y += 62;

  // --- Investigation Entries ---
  const referencedDocs = new Map<
    string,
    { doc_id: string; title: string; type: string; date: string }
  >();

  results.forEach((result, idx) => {
    for (const cit of result.citations) {
      if (cit.doc_id && !referencedDocs.has(cit.doc_id)) {
        const matchedDoc = caseData?.documents.find(
          (d) => d.doc_id === cit.doc_id
        );
        referencedDocs.set(cit.doc_id, {
          doc_id: cit.doc_id,
          title: matchedDoc?.title ?? cit.doc_title ?? cit.doc_id,
          type: matchedDoc?.type ?? "Exhibit",
          date: matchedDoc?.date ?? "",
        });
      }
    }

    ensureSpace(120);

    // Divider line
    setDraw(doc, COLORS.border);
    doc.setLineWidth(1);
    doc.line(margin, y, pageWidth - margin, y);
    y += 14;

    // Query title & timestamp
    const statusStyle = getStatusColors(result.verification_status);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    setText(doc, COLORS.indigo);
    doc.text(`QUERY ${idx + 1}`, margin, y);

    // Status badge on right
    const badgeText = result.conflicts.length > 0 && !result.abstained
      ? `${statusStyle.label}  |  CONFLICT (${result.conflicts.length})`
      : statusStyle.label;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    const badgeW = doc.getTextWidth(badgeText) + 14;
    setFill(doc, statusStyle.bg);
    setDraw(doc, statusStyle.border);
    doc.roundedRect(pageWidth - margin - badgeW, y - 10, badgeW, 15, 3, 3, "FD");
    setText(doc, statusStyle.text);
    doc.text(badgeText, pageWidth - margin - badgeW / 2, y, {
      align: "center",
    });

    y += 15;

    // Question text
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11.5);
    setText(doc, COLORS.ink);
    const qLines = doc.splitTextToSize(
      sanitizePdfText(result.question),
      contentWidth
    );
    ensureSpace(qLines.length * 14 + 12);
    doc.text(qLines, margin, y);
    y += qLines.length * 14 + 6;

    // Sub-metadata line
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    setText(doc, COLORS.inkMuted);
    const metaText = sanitizePdfText(
      `Confidence: ${result.confidence.toUpperCase()}  |  Top similarity: ${result.top_similarity.toFixed(3)}  |  Threshold: ${result.threshold.toFixed(2)}  |  Citations matched: ${result.citations.filter((c) => c.verified).length}/${result.citations.length}`
    );
    doc.text(metaText, margin, y);
    y += 14;

    // Answer box
    const answerText = sanitizePdfText(
      result.abstained
        ? "Insufficient evidence in the case file."
        : result.answer
    );
    doc.setFont("helvetica", result.abstained ? "bold" : "normal");
    doc.setFontSize(10);
    const ansLines = doc.splitTextToSize(answerText, contentWidth - 20);
    const ansHeight = ansLines.length * 13.5 + 16;
    ensureSpace(ansHeight + 8);
    setFill(doc, result.abstained ? COLORS.abstainBg : COLORS.surface);
    setDraw(
      doc,
      result.abstained
        ? COLORS.abstainBorder
        : result.verification_status === "unverified"
          ? COLORS.unverifiedBorder
          : COLORS.border
    );
    doc.roundedRect(margin, y, contentWidth, ansHeight, 4, 4, "FD");
    setText(
      doc,
      result.abstained ? COLORS.abstainText : COLORS.ink
    );
    doc.text(ansLines, margin + 10, y + 14);
    y += ansHeight + 8;

    // Optional model note for abstain
    if (result.model_note) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(9);
      const noteLines = doc.splitTextToSize(
        sanitizePdfText(`Note: ${result.model_note}`),
        contentWidth - 8
      );
      ensureSpace(noteLines.length * 12 + 6);
      setText(doc, COLORS.inkSecondary);
      doc.text(noteLines, margin + 4, y + 8);
      y += noteLines.length * 12 + 12;
    }

    // Unverified warning line
    if (!result.abstained && result.verification_status === "unverified") {
      ensureSpace(22);
      setFill(doc, COLORS.unverifiedBg);
      setDraw(doc, COLORS.unverifiedBorder);
      doc.roundedRect(margin, y, contentWidth, 20, 3, 3, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      setText(doc, COLORS.unverifiedText);
      doc.text(
        "Warning: One or more cited quotes could not be matched verbatim to the source.",
        margin + 8,
        y + 13
      );
      y += 28;
    }

    // Conflicts section
    if (result.conflicts.length > 0) {
      ensureSpace(36);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      setText(doc, COLORS.conflictText);
      doc.text(
        `CONFLICTS DETECTED (${result.conflicts.length}) - Documents disagree`,
        margin,
        y + 8
      );
      y += 14;

      for (const conflict of result.conflicts) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        const cLines = doc.splitTextToSize(
          sanitizePdfText(conflict),
          contentWidth - 20
        );
        const cH = cLines.length * 12 + 12;
        ensureSpace(cH + 6);
        setFill(doc, COLORS.conflictBg);
        setDraw(doc, COLORS.conflictBorder);
        doc.roundedRect(margin, y, contentWidth, cH, 3, 3, "FD");
        setText(doc, COLORS.ink);
        doc.text(cLines, margin + 10, y + 12);
        y += cH + 6;
      }
      y += 4;
    }

    // Citations section
    if (result.citations.length > 0) {
      ensureSpace(32);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      setText(doc, COLORS.inkSecondary);
      doc.text(`CITATIONS (${result.citations.length})`, margin, y + 8);
      y += 14;

      for (const cit of result.citations) {
        const citColor = cit.verified ? COLORS.verifiedText : COLORS.unverifiedText;
        const citBg = cit.verified ? COLORS.verifiedBg : COLORS.unverifiedBg;
        const citBorder = cit.verified
          ? COLORS.verifiedBorder
          : COLORS.unverifiedBorder;

        const headerStr = sanitizePdfText(
          `[${cit.chunk_id}]  ${cit.verified ? "VERIFIED" : "UNVERIFIED"}${cit.doc_title ? `  -  ${cit.doc_title}` : ""}${typeof cit.similarity === "number" ? `  (sim ${cit.similarity.toFixed(3)})` : ""}`
        );

        doc.setFont("courier", "normal");
        doc.setFontSize(8.5);
        const quoteLines = doc.splitTextToSize(
          sanitizePdfText(`"${cit.quote}"`),
          contentWidth - 20
        );
        const cardH = 16 + quoteLines.length * 10.8 + 8;
        ensureSpace(cardH + 6);

        setFill(doc, citBg);
        setDraw(doc, citBorder);
        doc.roundedRect(margin, y, contentWidth, cardH, 3, 3, "FD");

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.2);
        setText(doc, citColor);
        doc.text(headerStr, margin + 8, y + 11);

        doc.setFont("courier", "normal");
        doc.setFontSize(8.3);
        setText(doc, COLORS.ink);
        doc.text(quoteLines, margin + 10, y + 23);
        y += cardH + 5;
      }
    }

    y += 10;
  });

  // --- Referenced Exhibits Index ---
  if (referencedDocs.size > 0) {
    ensureSpace(64);
    setDraw(doc, COLORS.border);
    doc.line(margin, y, pageWidth - margin, y);
    y += 16;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    setText(doc, COLORS.indigo);
    doc.text("Referenced Exhibits Summary", margin, y);
    y += 14;

    for (const item of referencedDocs.values()) {
      ensureSpace(18);
      doc.setFont("courier", "bold");
      doc.setFontSize(8.5);
      setText(doc, COLORS.indigo);
      doc.text(sanitizePdfText(item.doc_id), margin, y);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      setText(doc, COLORS.ink);
      doc.text(
        sanitizePdfText(`${item.title}  (${item.type}, ${item.date})`),
        margin + 46,
        y
      );
      y += 15;
    }
  }

  // --- Footer on every page ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    setDraw(doc, COLORS.border);
    doc.setLineWidth(0.7);
    doc.line(margin, pageHeight - 28, pageWidth - margin, pageHeight - 28);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    setText(doc, COLORS.inkMuted);
    doc.text(
      "ForensicQuery  |  Fictional data. AI output is a lead, not proof.",
      margin,
      pageHeight - 15
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 15, {
      align: "right",
    });
  }

  const safeCaseId = (caseData?.case_id ?? "report").replace(/[^a-zA-Z0-9_-]/g, "");
  doc.save(`ForensicQuery-${safeCaseId}-report.pdf`);
}

export interface EvalPdfRow {
  id: string;
  question: string;
  type: "answerable" | "contradiction" | "unanswerable";
  expectedDocIds: string[];
  similarity: number | null;
  status: "pass" | "fail" | "not_scored" | "pending";
  detail: string;
}

export interface EvalPdfMetricCard {
  label: string;
  value: string;
  sublabel: string;
  tone: "verified" | "indigo" | "conflict" | "abstain" | "unverified";
}

export interface EvalPdfReportPayload {
  thresholdUsed: number;
  totalQuestions: number;
  answeredCount: number;
  passedCount: number;
  answerableCount: number;
  contradictionCount: number;
  unanswerableCount: number;
  metrics: EvalPdfMetricCard[];
  rows: EvalPdfRow[];
}

function getTonePalette(tone: EvalPdfMetricCard["tone"]) {
  switch (tone) {
    case "verified":
      return {
        text: COLORS.verifiedText,
        bg: COLORS.verifiedBg,
        border: COLORS.verifiedBorder,
      };
    case "conflict":
      return {
        text: COLORS.conflictText,
        bg: COLORS.conflictBg,
        border: COLORS.conflictBorder,
      };
    case "abstain":
      return {
        text: COLORS.abstainText,
        bg: COLORS.abstainBg,
        border: COLORS.abstainBorder,
      };
    case "unverified":
      return {
        text: COLORS.unverifiedText,
        bg: COLORS.unverifiedBg,
        border: COLORS.unverifiedBorder,
      };
    default:
      return {
        text: COLORS.indigo,
        bg: COLORS.surface,
        border: COLORS.border,
      };
  }
}

export function exportEvalPdf(payload: EvalPdfReportPayload): void {
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "pt",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 36;
  const contentWidth = pageWidth - margin * 2;
  const footerReserve = 38;

  // --- Header Band (Page 1) ---
  setFill(doc, COLORS.indigo);
  doc.rect(0, 0, pageWidth, 74, "F");
  setFill(doc, COLORS.teal);
  doc.rect(0, 74, pageWidth, 4, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  setText(doc, COLORS.white);
  doc.text("ForensicQuery", margin, 32);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10.5);
  doc.setTextColor(224, 231, 255);
  doc.text("Evaluation Metrics & Benchmark Pass/Fail Report", margin, 51);

  const exportedAt = new Date().toLocaleString();
  doc.setFontSize(8.8);
  doc.text(
    sanitizePdfText(`Exported: ${exportedAt}`),
    pageWidth - margin,
    32,
    { align: "right" }
  );
  doc.text(
    sanitizePdfText(
      `Threshold used: ${payload.thresholdUsed.toFixed(2)}  |  Passed: ${payload.passedCount}/${payload.answeredCount} evaluated`
    ),
    pageWidth - margin,
    49,
    { align: "right" }
  );

  let y = 92;

  // --- Permanent Disclaimer Strip ---
  setFill(doc, COLORS.highlight);
  setDraw(doc, { r: 234, g: 179, b: 8 });
  doc.roundedRect(margin, y, contentWidth, 22, 4, 4, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  setText(doc, COLORS.ink);
  doc.text(
    "Fictional data. AI output is a lead, not proof.",
    pageWidth / 2,
    y + 14.5,
    { align: "center" }
  );
  y += 34;

  // --- Benchmark Overview Line ---
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  setText(doc, COLORS.inkSecondary);
  doc.text(
    sanitizePdfText(
      `Suite: data/eval-questions.json (${payload.totalQuestions} questions: ${payload.answerableCount} answerable, ${payload.contradictionCount} contradiction, ${payload.unanswerableCount} unanswerable)   |   Similarity threshold: ${payload.thresholdUsed.toFixed(2)}`
    ),
    margin,
    y
  );
  y += 14;

  // --- 5 Metric Summary Cards ---
  const gap = 10;
  const cardWidth =
    (contentWidth - gap * (payload.metrics.length - 1)) /
    Math.max(payload.metrics.length, 1);

  payload.metrics.forEach((metric, idx) => {
    const palette = getTonePalette(metric.tone);
    const x = margin + idx * (cardWidth + gap);
    setFill(doc, palette.bg);
    setDraw(doc, palette.border);
    doc.roundedRect(x, y, cardWidth, 56, 5, 5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    setText(doc, COLORS.inkSecondary);
    doc.text(sanitizePdfText(metric.label), x + 10, y + 16);

    doc.setFont("courier", "bold");
    doc.setFontSize(18);
    setText(doc, palette.text);
    doc.text(sanitizePdfText(metric.value), x + 10, y + 36);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.6);
    setText(doc, COLORS.inkMuted);
    doc.text(sanitizePdfText(metric.sublabel), x + 10, y + 48);
  });

  y += 74;

  // --- Benchmark Pass / Fail Summary Table ---
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  setText(doc, COLORS.indigo);
  doc.text("Per-Question Benchmark Results", margin, y);
  y += 10;

  const columns = [
    { label: "ID", width: 42 },
    { label: "Question & Expected Docs", width: 274 },
    { label: "Type", width: 82 },
    { label: "Top Sim", width: 52 },
    { label: "Result", width: 74 },
    { label: "Failure Reason / Details", width: contentWidth - (42 + 274 + 82 + 52 + 74) },
  ];

  const colX: number[] = [];
  let runningX = margin;
  for (const col of columns) {
    colX.push(runningX);
    runningX += col.width;
  }

  const drawTableHeader = () => {
    setFill(doc, { r: 238, g: 242, b: 255 });
    setDraw(doc, COLORS.border);
    doc.rect(margin, y, contentWidth, 22, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    setText(doc, COLORS.inkSecondary);
    columns.forEach((col, i) => {
      doc.text(col.label, colX[i] + 6, y + 14);
    });
    y += 22;
  };

  drawTableHeader();

  payload.rows.forEach((row, rowIndex) => {
    const qLines = doc.splitTextToSize(
      sanitizePdfText(row.question),
      columns[1].width - 12
    );
    const expectedLine =
      row.expectedDocIds.length > 0
        ? sanitizePdfText(`Expected: ${row.expectedDocIds.join(", ")}`)
        : "";
    const detailLines = doc.splitTextToSize(
      sanitizePdfText(row.detail || "-"),
      columns[5].width - 12
    );

    const textLinesCount = Math.max(
      qLines.length + (expectedLine ? 1 : 0),
      detailLines.length,
      1
    );
    const rowHeight = Math.max(26, textLinesCount * 10.6 + 12);

    if (y + rowHeight > pageHeight - footerReserve) {
      doc.addPage();
      y = margin;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      setText(doc, COLORS.indigo);
      doc.text("Per-Question Benchmark Results (continued)", margin, y + 8);
      y += 16;
      drawTableHeader();
    }

    // Alternating subtle row background
    setFill(doc, rowIndex % 2 === 1 ? COLORS.surface : COLORS.white);
    setDraw(doc, COLORS.border);
    doc.rect(margin, y, contentWidth, rowHeight, "FD");

    // ID
    doc.setFont("courier", "bold");
    doc.setFontSize(8);
    setText(doc, COLORS.indigo);
    doc.text(sanitizePdfText(row.id), colX[0] + 6, y + 14);

    // Question + expected docs
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    setText(doc, COLORS.ink);
    doc.text(qLines, colX[1] + 6, y + 13);
    if (expectedLine) {
      doc.setFont("courier", "normal");
      doc.setFontSize(6.9);
      setText(doc, COLORS.inkMuted);
      doc.text(expectedLine, colX[1] + 6, y + 13 + qLines.length * 10.2 + 2);
    }

    // Type pill
    const typeLabel =
      row.type === "contradiction"
        ? "Contradiction"
        : row.type === "unanswerable"
          ? "Unanswerable"
          : "Answerable";
    const typePalette =
      row.type === "contradiction"
        ? getTonePalette("conflict")
        : row.type === "unanswerable"
          ? getTonePalette("abstain")
          : getTonePalette("verified");
    const typeBadgeW = Math.min(columns[2].width - 10, 72);
    setFill(doc, typePalette.bg);
    setDraw(doc, typePalette.border);
    doc.roundedRect(colX[2] + 5, y + 6, typeBadgeW, 14, 3, 3, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.1);
    setText(doc, typePalette.text);
    doc.text(typeLabel, colX[2] + 5 + typeBadgeW / 2, y + 15.5, {
      align: "center",
    });

    // Top similarity
    doc.setFont("courier", "normal");
    doc.setFontSize(8);
    setText(doc, COLORS.inkSecondary);
    doc.text(
      row.similarity !== null ? row.similarity.toFixed(3) : "-",
      colX[3] + 6,
      y + 14
    );

    // Pass / Fail / Not Scored / Pending pill
    const resLabel =
      row.status === "pass"
        ? "PASS"
        : row.status === "fail"
          ? "FAIL"
          : row.status === "not_scored"
            ? "NOT SCORED"
            : "PENDING";
    const resPalette =
      row.status === "pass"
        ? getTonePalette("verified")
        : row.status === "fail"
          ? getTonePalette("unverified")
          : row.status === "not_scored"
            ? {
                text: { r: 71, g: 85, b: 105 },
                bg: { r: 241, g: 245, b: 249 },
                border: { r: 203, g: 213, b: 225 },
              }
            : {
                text: COLORS.inkMuted,
                bg: COLORS.surface,
                border: COLORS.border,
              };
    const resBadgeW = row.status === "not_scored" ? 64 : 48;
    setFill(doc, resPalette.bg);
    setDraw(doc, resPalette.border);
    doc.roundedRect(colX[4] + 5, y + 6, resBadgeW, 14, 3, 3, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.9);
    setText(doc, resPalette.text);
    doc.text(resLabel, colX[4] + 5 + resBadgeW / 2, y + 15.5, {
      align: "center",
    });

    // Failure reason / details
    doc.setFont("helvetica", row.status === "fail" ? "bold" : "normal");
    doc.setFontSize(7.8);
    setText(
      doc,
      row.status === "pass"
        ? COLORS.verifiedText
        : row.status === "fail"
          ? COLORS.unverifiedText
          : row.status === "not_scored"
            ? { r: 71, g: 85, b: 105 }
            : COLORS.inkMuted
    );
    doc.text(detailLines, colX[5] + 6, y + 13);

    y += rowHeight;
  });

  // --- Footer on every page ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    setDraw(doc, COLORS.border);
    doc.setLineWidth(0.7);
    doc.line(margin, pageHeight - 24, pageWidth - margin, pageHeight - 24);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    setText(doc, COLORS.inkMuted);
    doc.text(
      "ForensicQuery  |  Evaluation Benchmark Report  |  Fictional data. AI output is a lead, not proof.",
      margin,
      pageHeight - 12
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 12, {
      align: "right",
    });
  }

  doc.save("ForensicQuery-eval-benchmark-report.pdf");
}

