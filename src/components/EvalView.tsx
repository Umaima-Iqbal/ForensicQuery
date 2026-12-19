import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  FileDown,
  Loader2,
  Play,
  RefreshCw,
  Scale,
  XCircle,
} from "lucide-react";
import type {
  EvalQuestion,
  EvalQuestionType,
  QueryResultPayload,
} from "../types";
import { exportEvalPdf } from "../utils/exportPdf";

interface EvalEvaluation {
  passed: boolean;
  answerPass: boolean;
  citationPass: boolean;
  conflictPass: boolean;
  abstainPass: boolean;
  falseAbstain: boolean;
  failureReason: string;
  passDetail: string;
}

interface EvalRowResult extends EvalEvaluation {
  caseId: string;
  type: EvalQuestionType;
  similarity: number;
  error?: string;
}

function getCitedDocIds(res: QueryResultPayload): Set<string> {
  const ids = new Set<string>();
  for (const cit of res.citations) {
    if (cit.doc_id) {
      ids.add(cit.doc_id);
    } else if (cit.chunk_id) {
      const m = cit.chunk_id.match(/^(DOC-?\d{2})/i);
      if (m) ids.add(m[1].toUpperCase());
    }
  }
  return ids;
}

function scoreEvalResult(
  tc: EvalQuestion,
  res: QueryResultPayload
): EvalEvaluation {
  if (tc.type === "unanswerable") {
    const passed = res.abstained === true;
    return {
      passed,
      answerPass: passed,
      citationPass: true,
      conflictPass: true,
      abstainPass: passed,
      falseAbstain: false,
      failureReason: passed ? "" : "Did not abstain on unanswerable question",
      passDetail: `Abstained (${res.abstain_reason ?? "insufficient_evidence"})`,
    };
  }

  const failures: string[] = [];
  const answerLower = res.answer.toLowerCase();
  const expectedSet = new Set(tc.expected_doc_ids.map((id) => id.toUpperCase()));
  const citedDocs = getCitedDocIds(res);
  const matchingExpectedDocs = Array.from(citedDocs).filter((id) =>
    expectedSet.has(id.toUpperCase())
  );

  const allCitationsVerified =
    res.citations.length > 0 && res.citations.every((c) => c.verified);

  if (tc.type === "answerable") {
    const falseAbstain = res.abstained === true;
    if (falseAbstain) {
      failures.push(
        `False abstain (${res.abstain_reason ?? "insufficient_evidence"})`
      );
    }

    const reqAll = (tc.expected_keywords_all ?? []).filter(
      (k) => k.trim().length > 0
    );
    const reqAny = (tc.expected_keywords_any ?? []).filter(
      (k) => k.trim().length > 0
    );

    const missingAll = reqAll.filter(
      (k) => !answerLower.includes(k.toLowerCase())
    );
    const matchedAny =
      reqAny.length === 0 ||
      reqAny.some((k) => answerLower.includes(k.toLowerCase()));

    if (!falseAbstain && missingAll.length > 0) {
      failures.push(`Missing required keyword(s): ${missingAll.join(", ")}`);
    }
    if (!falseAbstain && !matchedAny) {
      failures.push(`Missing any expected keyword (${reqAny.join(" / ")})`);
    }

    if (!falseAbstain && res.citations.length === 0) {
      failures.push("No citations returned");
    } else if (!falseAbstain && !allCitationsVerified) {
      const badCount = res.citations.filter((c) => !c.verified).length;
      failures.push(`${badCount}/${res.citations.length} quote(s) unverified`);
    }

    if (!falseAbstain && expectedSet.size > 0 && matchingExpectedDocs.length === 0) {
      failures.push(
        `Cited docs (${Array.from(citedDocs).join(", ") || "none"}) missed expected (${tc.expected_doc_ids.join(", ")})`
      );
    }

    const passed = failures.length === 0;
    return {
      passed,
      answerPass: passed,
      citationPass: !falseAbstain && allCitationsVerified,
      conflictPass: true,
      abstainPass: !falseAbstain,
      falseAbstain,
      failureReason: failures.join("; "),
      passDetail: `Verified ${res.citations.length}/${res.citations.length} quotes · Docs: ${matchingExpectedDocs.join(", ")}`,
    };
  }

  // Contradiction scoring:
  // not abstained, conflicts non-empty, all citations verified, >= 2 distinct expected doc_ids cited
  const abstained = res.abstained === true;
  if (abstained) {
    failures.push(
      `Abstained unexpectedly (${res.abstain_reason ?? "insufficient_evidence"})`
    );
  }

  const conflictDetected = !abstained && res.conflicts.length > 0;
  if (!abstained && !conflictDetected) {
    failures.push("conflicts array is empty");
  }

  if (!abstained && res.citations.length === 0) {
    failures.push("No citations returned");
  } else if (!abstained && !allCitationsVerified) {
    const badCount = res.citations.filter((c) => !c.verified).length;
    failures.push(`${badCount}/${res.citations.length} quote(s) unverified`);
  }

  if (!abstained && matchingExpectedDocs.length < 2) {
    failures.push(
      `Cited ${matchingExpectedDocs.length}/2 distinct expected docs (${matchingExpectedDocs.join(", ") || "none"})`
    );
  }

  const passed = failures.length === 0;
  return {
    passed,
    answerPass: passed,
    citationPass: !abstained && allCitationsVerified,
    conflictPass: conflictDetected,
    abstainPass: !abstained,
    falseAbstain: false,
    failureReason: failures.join("; "),
    passDetail: `${res.conflicts.length} conflict(s) · ${res.citations.length} verified · Docs: ${matchingExpectedDocs.join(", ")}`,
  };
}

function TypeLabel({ type }: { type: EvalQuestionType }) {
  if (type === "contradiction") {
    return (
      <span className="inline-flex items-center rounded border border-conflict-border bg-conflict-bg px-2 py-0.5 text-[11.5px] font-semibold text-conflict whitespace-nowrap">
        Contradiction
      </span>
    );
  }
  if (type === "unanswerable") {
    return (
      <span className="inline-flex items-center rounded border border-abstain-border bg-abstain-bg px-2 py-0.5 text-[11.5px] font-semibold text-abstain whitespace-nowrap">
        Unanswerable
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded border border-verified-border bg-verified-bg px-2 py-0.5 text-[11.5px] font-semibold text-verified whitespace-nowrap">
      Answerable
    </span>
  );
}

export function EvalView({ defaultThreshold }: { defaultThreshold: number }) {
  const [questions, setQuestions] = useState<EvalQuestion[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [running, setRunning] = useState(false);
  const [currentIndex, setCurrentIndex] = useState<number | null>(null);
  const [rows, setRows] = useState<EvalRowResult[]>([]);
  const [thresholdUsed, setThresholdUsed] = useState<number>(defaultThreshold);
  const [exportedRecently, setExportedRecently] = useState(false);

  const loadQuestions = useCallback(async () => {
    try {
      setLoadingQuestions(true);
      setLoadError(null);
      const res = await fetch("/api/eval-questions");
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : "Could not load eval questions."
        );
      }
      if (!Array.isArray(data)) {
        throw new Error("Invalid eval questions payload.");
      }
      setQuestions(data as EvalQuestion[]);
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Unable to load evaluation questions."
      );
    } finally {
      setLoadingQuestions(false);
    }
  }, []);

  useEffect(() => {
    loadQuestions();
  }, [loadQuestions]);

  useEffect(() => {
    if (!running && rows.length === 0) {
      setThresholdUsed(defaultThreshold);
    }
  }, [defaultThreshold, running, rows.length]);

  const handleRunEval = async () => {
    if (questions.length === 0 || running) return;
    const runThreshold = defaultThreshold;
    setThresholdUsed(runThreshold);
    setRunning(true);
    setRows([]);

    for (let i = 0; i < questions.length; i++) {
      const tc = questions[i];
      setCurrentIndex(i);
      try {
        const res = await fetch("/api/query", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question: tc.question,
            threshold: runThreshold,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setRows((prev) => [
            ...prev,
            {
              caseId: tc.id,
              type: tc.type,
              passed: false,
              answerPass: false,
              citationPass: false,
              conflictPass: false,
              abstainPass: false,
              falseAbstain: false,
              similarity: 0,
              failureReason:
                typeof data?.error === "string" ? data.error : "API error",
              passDetail: "",
              error: typeof data?.error === "string" ? data.error : "API error",
            },
          ]);
          continue;
        }
        const check = scoreEvalResult(tc, data as QueryResultPayload);
        setRows((prev) => [
          ...prev,
          {
            caseId: tc.id,
            type: tc.type,
            similarity: data.top_similarity ?? 0,
            ...check,
          },
        ]);
      } catch {
        setRows((prev) => [
          ...prev,
          {
            caseId: tc.id,
            type: tc.type,
            passed: false,
            answerPass: false,
            citationPass: false,
            conflictPass: false,
            abstainPass: false,
            falseAbstain: false,
            similarity: 0,
            failureReason: "Network error",
            passDetail: "",
            error: "Network error",
          },
        ]);
      }
    }

    setCurrentIndex(null);
    setRunning(false);
  };

  const pct = (count: number, total: number) =>
    total === 0 ? "—" : `${Math.round((count / total) * 100)}%`;

  const answerableRows = rows.filter((r) => r.type === "answerable");
  const contradictionRows = rows.filter((r) => r.type === "contradiction");
  const nonAbstainRows = rows.filter((r) => r.type !== "unanswerable");
  const unanswerableRows = rows.filter((r) => r.type === "unanswerable");

  const answerAcc = pct(
    answerableRows.filter((r) => r.answerPass).length,
    answerableRows.length
  );
  const citationAcc = pct(
    nonAbstainRows.filter((r) => r.citationPass).length,
    nonAbstainRows.length
  );
  const conflictRate = pct(
    contradictionRows.filter((r) => r.conflictPass).length,
    contradictionRows.length
  );
  const abstainAcc = pct(
    unanswerableRows.filter((r) => r.abstainPass).length,
    unanswerableRows.length
  );
  const falseAbstainRate = pct(
    answerableRows.filter((r) => r.falseAbstain).length,
    answerableRows.length
  );

  const totalPassed = rows.filter((r) => r.passed).length;

  const answerableCount = questions.filter((q) => q.type === "answerable").length;
  const contradictionCount = questions.filter(
    (q) => q.type === "contradiction"
  ).length;
  const unanswerableCount = questions.filter(
    (q) => q.type === "unanswerable"
  ).length;

  const handleExportPdf = () => {
    if (rows.length === 0 || running) return;
    exportEvalPdf({
      thresholdUsed,
      totalQuestions: questions.length,
      answeredCount: rows.length,
      passedCount: totalPassed,
      answerableCount,
      contradictionCount,
      unanswerableCount,
      metrics: [
        {
          label: "Answer accuracy",
          value: answerAcc,
          sublabel: `${answerableRows.filter((r) => r.answerPass).length}/${answerableRows.length || answerableCount} answerable`,
          tone: "verified",
        },
        {
          label: "Citation accuracy",
          value: citationAcc,
          sublabel: `${nonAbstainRows.filter((r) => r.citationPass).length}/${nonAbstainRows.length || answerableCount + contradictionCount} verified`,
          tone: "indigo",
        },
        {
          label: "Conflict detection",
          value: conflictRate,
          sublabel: `${contradictionRows.filter((r) => r.conflictPass).length}/${contradictionRows.length || contradictionCount} contradiction`,
          tone: "conflict",
        },
        {
          label: "Abstain accuracy",
          value: abstainAcc,
          sublabel: `${unanswerableRows.filter((r) => r.abstainPass).length}/${unanswerableRows.length || unanswerableCount} unanswerable`,
          tone: "abstain",
        },
        {
          label: "False-abstain rate",
          value: falseAbstainRate,
          sublabel: `${answerableRows.filter((r) => r.falseAbstain).length}/${answerableRows.length || answerableCount} answerable`,
          tone: "unverified",
        },
      ],
      rows: questions.map((tc) => {
        const res = rows.find((r) => r.caseId === tc.id);
        return {
          id: tc.id,
          question: tc.question,
          type: tc.type,
          expectedDocIds: tc.expected_doc_ids,
          similarity: res ? res.similarity : null,
          status: !res ? "pending" : res.passed ? "pass" : "fail",
          detail: !res
            ? "Pending"
            : res.passed
              ? res.passDetail || "All checks passed"
              : res.error ?? res.failureReason,
        };
      }),
    });
    setExportedRecently(true);
    window.setTimeout(() => setExportedRecently(false), 2000);
  };

  return (
    <div className="scroll-pane h-full w-full overflow-y-auto bg-transparent px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-col gap-4 border-b border-hairline pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[12px] font-medium text-amber tabular-nums">
              data/eval-questions.json · {questions.length} questions · Threshold used:{" "}
              <strong className="font-semibold text-ink">
                {thresholdUsed.toFixed(2)}
              </strong>
            </p>
            <h1 className="mt-1.5 font-serif text-[26px] font-semibold tracking-tight text-ink sm:text-[32px]">
              Evaluation Benchmark
            </h1>
            <p className="mt-1.5 max-w-2xl text-[14.5px] leading-relaxed text-ink-secondary">
              Runs {answerableCount} answerable, {contradictionCount}{" "}
              contradiction, and {unanswerableCount} unanswerable questions
              against the unchanged query pipeline.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center shrink-0">
            <button
              type="button"
              disabled={running || rows.length === 0}
              onClick={handleExportPdf}
              title={
                rows.length === 0
                  ? "Run the evaluation benchmark first to export results"
                  : "Download evaluation metrics and pass/fail table as PDF"
              }
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-hairline bg-surface px-4 text-[13.5px] font-semibold text-ink transition-colors hover:border-amber hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-45 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber focus-visible:ring-offset-2 whitespace-nowrap"
            >
              {exportedRecently ? (
                <Check className="h-4 w-4 text-verified" aria-hidden="true" />
              ) : (
                <FileDown className="h-4 w-4 text-amber" aria-hidden="true" />
              )}
              <span>{exportedRecently ? "PDF Saved" : "Export PDF"}</span>
            </button>
            <button
              type="button"
              disabled={running || loadingQuestions || questions.length === 0}
              onClick={handleRunEval}
              className="glow-cta inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-md px-5 text-[14px] font-semibold text-white transition-all disabled:opacity-55 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber focus-visible:ring-offset-2 whitespace-nowrap"
            >
              {running ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {running
                  ? `Running ${(currentIndex ?? 0) + 1}/${questions.length}...`
                  : rows.length > 0
                    ? "Re-run evaluation"
                    : `Run ${questions.length} eval questions`}
              </span>
            </button>
          </div>
        </div>

        {loadingQuestions ? (
          <div className="mt-6 flex items-center gap-2.5 rounded-lg border border-hairline bg-surface p-6 text-[14px] text-ink-secondary">
            <Loader2 className="h-4 w-4 animate-spin text-amber" />
            <span>Loading evaluation questions from data/eval-questions.json...</span>
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="mt-6 flex flex-col items-start gap-3 rounded-lg border border-unverified-border bg-unverified-bg p-5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5 text-unverified">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <p className="font-semibold">Unable to load eval questions</p>
                <p className="mt-0.5 text-[13.5px] text-ink-secondary">
                  {loadError}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={loadQuestions}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-unverified bg-surface px-4 text-[13px] font-semibold text-unverified hover:bg-elevated"
            >
              <RefreshCw className="h-4 w-4" />
              Retry
            </button>
          </div>
        ) : (
          <>
            {/* 5 Required Metric Cards */}
            <div className="mt-6 grid grid-cols-2 gap-3.5 md:grid-cols-3 lg:grid-cols-5">
              <div className="glow-card rounded-lg border border-hairline p-4">
                <p className="text-[12.5px] font-medium text-ink-muted">
                  Answer accuracy
                </p>
                <p className="mt-2 font-mono text-[28px] font-semibold text-verified tabular-nums">
                  {answerAcc}
                </p>
                <p className="mt-1 text-[11.5px] text-ink-muted tabular-nums">
                  {answerableRows.filter((r) => r.answerPass).length}/
                  {answerableRows.length || answerableCount} answerable
                </p>
              </div>

              <div className="glow-card rounded-lg border border-hairline p-4">
                <p className="text-[12.5px] font-medium text-ink-muted">
                  Citation accuracy
                </p>
                <p className="mt-2 font-mono text-[28px] font-semibold text-amber tabular-nums">
                  {citationAcc}
                </p>
                <p className="mt-1 text-[11.5px] text-ink-muted tabular-nums">
                  {nonAbstainRows.filter((r) => r.citationPass).length}/
                  {nonAbstainRows.length || answerableCount + contradictionCount}{" "}
                  verified
                </p>
              </div>

              <div className="glow-card rounded-lg border border-hairline p-4">
                <p className="text-[12.5px] font-medium text-ink-muted">
                  Conflict detection
                </p>
                <p className="mt-2 font-mono text-[28px] font-semibold text-conflict tabular-nums">
                  {conflictRate}
                </p>
                <p className="mt-1 text-[11.5px] text-ink-muted tabular-nums">
                  {contradictionRows.filter((r) => r.conflictPass).length}/
                  {contradictionRows.length || contradictionCount} contradiction
                </p>
              </div>

              <div className="glow-card rounded-lg border border-hairline p-4">
                <p className="text-[12.5px] font-medium text-ink-muted">
                  Abstain accuracy
                </p>
                <p className="mt-2 font-mono text-[28px] font-semibold text-abstain tabular-nums">
                  {abstainAcc}
                </p>
                <p className="mt-1 text-[11.5px] text-ink-muted tabular-nums">
                  {unanswerableRows.filter((r) => r.abstainPass).length}/
                  {unanswerableRows.length || unanswerableCount} unanswerable
                </p>
              </div>

              <div className="glow-card col-span-2 rounded-lg border border-hairline p-4 md:col-span-1">
                <p className="text-[12.5px] font-medium text-ink-muted">
                  False-abstain rate
                </p>
                <p className="mt-2 font-mono text-[28px] font-semibold text-unverified tabular-nums">
                  {falseAbstainRate}
                </p>
                <p className="mt-1 text-[11.5px] text-ink-muted tabular-nums">
                  {answerableRows.filter((r) => r.falseAbstain).length}/
                  {answerableRows.length || answerableCount} answerable
                </p>
              </div>
            </div>

            {rows.length > 0 && (
              <p className="mt-3 text-[12.5px] font-medium text-ink-secondary tabular-nums">
                Overall passed:{" "}
                <span className="font-mono font-semibold text-ink">
                  {totalPassed}/{rows.length}
                </span>{" "}
                · Threshold used:{" "}
                <span className="font-mono font-semibold text-amber">
                  {thresholdUsed.toFixed(2)}
                </span>
              </p>
            )}

            {/* Per-question Pass / Fail Table */}
            <div className="glow-card mt-4 overflow-hidden rounded-lg border border-hairline">
              <div className="scroll-pane w-full overflow-x-auto">
                <table className="w-full min-w-[780px] border-collapse text-left text-[13.5px]">
                  <thead>
                    <tr className="border-b border-hairline bg-elevated text-[12px] font-semibold text-ink-muted">
                      <th className="px-4 py-3 whitespace-nowrap">ID</th>
                      <th className="px-4 py-3">Question</th>
                      <th className="px-4 py-3 whitespace-nowrap">Type</th>
                      <th className="px-4 py-3 whitespace-nowrap">Top Sim</th>
                      <th className="px-4 py-3 whitespace-nowrap">Result</th>
                      <th className="px-4 py-3">Failure Reason / Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {questions.map((tc, idx) => {
                      const res = rows.find((r) => r.caseId === tc.id);
                      const isRunningThis = running && currentIndex === idx;
                      return (
                        <tr key={tc.id} className="hover:bg-elevated/50">
                          <td className="px-4 py-3.5 font-mono text-[12px] font-semibold text-amber whitespace-nowrap tabular-nums">
                            {tc.id}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="font-medium leading-snug text-ink">
                              {tc.question}
                            </div>
                            {tc.expected_doc_ids.length > 0 && (
                              <div className="mt-1 font-mono text-[11px] text-ink-muted">
                                Expected docs: {tc.expected_doc_ids.join(", ")}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <TypeLabel type={tc.type} />
                          </td>
                          <td className="px-4 py-3.5 font-mono text-[12.5px] text-ink-secondary tabular-nums whitespace-nowrap">
                            {res ? res.similarity.toFixed(3) : "—"}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {isRunningThis ? (
                              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-amber">
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Running
                              </span>
                            ) : !res ? (
                              <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-muted">
                                <Scale className="h-3.5 w-3.5" />
                                Pending
                              </span>
                            ) : res.passed ? (
                              <span className="inline-flex items-center gap-1.5 rounded border border-verified-border bg-verified-bg px-2.5 py-0.5 text-[12px] font-semibold text-verified">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Pass
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 rounded border border-unverified-border bg-unverified-bg px-2.5 py-0.5 text-[12px] font-semibold text-unverified">
                                <XCircle className="h-3.5 w-3.5" />
                                Fail
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-[12.5px]">
                            {!res ? (
                              <span className="text-ink-muted">Ready to run</span>
                            ) : res.passed ? (
                              <span className="text-verified">
                                {res.passDetail || "All checks passed"}
                              </span>
                            ) : (
                              <span className="font-medium text-unverified">
                                {res.error ?? res.failureReason}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
