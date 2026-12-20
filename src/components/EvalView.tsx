import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileDown,
  Info,
  Loader2,
  Play,
  RefreshCw,
  Scale,
  Square,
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
  notScored?: boolean;
  error?: string;
  payload?: QueryResultPayload;
}

type EvalFilter =
  | "all"
  | "passed"
  | "failed"
  | "not_scored"
  | "answerable"
  | "contradiction"
  | "unanswerable";

const INTER_QUESTION_PAUSE_MS = 4000;
const RATE_LIMIT_RETRY_DELAY_MS = 15000;
const MAX_RATE_LIMIT_RETRIES = 3;

function isRateLimitError(status: number, message: string): boolean {
  if (status === 429) return true;
  const lower = message.toLowerCase();
  return (
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("rate limit")
  );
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

    if (
      !falseAbstain &&
      expectedSet.size > 0 &&
      matchingExpectedDocs.length === 0
    ) {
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

function MetricTooltip({ label, description }: { label: string; description: string }) {
  const [open, setOpen] = useState(false);

  return (
    <div
      className="relative inline-flex shrink-0"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        aria-label={`How ${label} is calculated`}
        aria-expanded={open}
        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-elevated hover:text-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber/50"
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="tooltip"
          className="pointer-events-none absolute right-0 top-7 z-30 w-56 rounded-md border border-hairline bg-white p-2.5 text-[11.5px] font-normal leading-relaxed text-ink-secondary shadow-lg"
        >
          {description}
        </div>
      )}
    </div>
  );
}

interface EvalViewProps {
  defaultThreshold: number;
  onOpenInQueryView?: (result: QueryResultPayload) => void;
}

export function EvalView({
  defaultThreshold,
  onOpenInQueryView,
}: EvalViewProps) {
  const [questions, setQuestions] = useState<EvalQuestion[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [running, setRunning] = useState(false);
  const [runPosition, setRunPosition] = useState(0);
  const [runTotal, setRunTotal] = useState(0);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [runNote, setRunNote] = useState<string>("");
  const [cancelledNotice, setCancelledNotice] = useState(false);

  const [rows, setRows] = useState<EvalRowResult[]>([]);
  const [thresholdUsed, setThresholdUsed] = useState<number>(defaultThreshold);
  const [exportedRecently, setExportedRecently] = useState(false);

  const [activeFilter, setActiveFilter] = useState<EvalFilter>("all");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const cancelRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const sleepTimerRef = useRef<number | null>(null);
  const sleepResolveRef = useRef<(() => void) | null>(null);

  const clearPendingSleep = useCallback(() => {
    if (sleepTimerRef.current !== null) {
      window.clearTimeout(sleepTimerRef.current);
      sleepTimerRef.current = null;
    }
    if (sleepResolveRef.current) {
      const resolve = sleepResolveRef.current;
      sleepResolveRef.current = null;
      resolve();
    }
  }, []);

  const cancellableSleep = useCallback(
    (ms: number) =>
      new Promise<void>((resolve) => {
        if (cancelRef.current) {
          resolve();
          return;
        }
        sleepResolveRef.current = resolve;
        sleepTimerRef.current = window.setTimeout(() => {
          sleepTimerRef.current = null;
          sleepResolveRef.current = null;
          resolve();
        }, ms);
      }),
    []
  );

  useEffect(() => {
    return () => {
      cancelRef.current = true;
      abortControllerRef.current?.abort();
      clearPendingSleep();
    };
  }, [clearPendingSleep]);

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

  const handleCancelRun = () => {
    cancelRef.current = true;
    abortControllerRef.current?.abort();
    clearPendingSleep();
    setRunNote("Cancelling run...");
  };

  const runQuestions = async (
    targets: EvalQuestion[],
    mode: "all" | "subset"
  ) => {
    if (targets.length === 0 || running) return;
    const runThreshold = mode === "all" ? defaultThreshold : thresholdUsed;
    cancelRef.current = false;
    setCancelledNotice(false);
    setThresholdUsed(runThreshold);
    setRunning(true);
    setRunTotal(targets.length);
    setRunPosition(0);
    setActiveCaseId(null);
    setRunNote("");

    if (mode === "all") {
      setRows([]);
      setExpandedIds(new Set());
    }

    const upsertRow = (newRow: EvalRowResult) => {
      setRows((prev) => {
        const exists = prev.some((r) => r.caseId === newRow.caseId);
        if (!exists) return [...prev, newRow];
        return prev.map((r) => (r.caseId === newRow.caseId ? newRow : r));
      });
    };

    const makeNotScored = (
      tc: EvalQuestion,
      errMsg: string
    ): EvalRowResult => ({
      caseId: tc.id,
      type: tc.type,
      passed: false,
      notScored: true,
      answerPass: false,
      citationPass: false,
      conflictPass: false,
      abstainPass: false,
      falseAbstain: false,
      similarity: 0,
      failureReason: errMsg,
      passDetail: "",
      error: errMsg,
    });

    for (let i = 0; i < targets.length; i++) {
      if (cancelRef.current) break;

      const tc = targets[i];

      if (i > 0) {
        setActiveCaseId(null);
        setRunNote("Pausing 4s before next question...");
        await cancellableSleep(INTER_QUESTION_PAUSE_MS);
        if (cancelRef.current) break;
      }

      setRunPosition(i + 1);
      setActiveCaseId(tc.id);
      setRunNote(`Querying ${tc.id}...`);

      for (let retry = 0; retry <= MAX_RATE_LIMIT_RETRIES; retry++) {
        if (cancelRef.current) break;

        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
          const res = await fetch("/api/query", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              question: tc.question,
              threshold: runThreshold,
            }),
            signal: controller.signal,
          });

          abortControllerRef.current = null;

          let data: Record<string, unknown> = {};
          try {
            data = (await res.json()) as Record<string, unknown>;
          } catch {
            data = {};
          }

          if (!res.ok) {
            const errMsg =
              typeof data?.error === "string"
                ? data.error
                : `API error (HTTP ${res.status})`;

            if (
              isRateLimitError(res.status, errMsg) &&
              retry < MAX_RATE_LIMIT_RETRIES
            ) {
              const nextRetry = retry + 1;
              setRunNote(
                `${tc.id} hit 429 — retry ${nextRetry}/${MAX_RATE_LIMIT_RETRIES} after 15s wait...`
              );
              await cancellableSleep(RATE_LIMIT_RETRY_DELAY_MS);
              if (cancelRef.current) break;
              setRunNote(`Retrying ${tc.id} (${nextRetry}/${MAX_RATE_LIMIT_RETRIES})...`);
              continue;
            }

            upsertRow(makeNotScored(tc, errMsg));
            break;
          }

          const payload = data as unknown as QueryResultPayload;
          const check = scoreEvalResult(tc, payload);
          upsertRow({
            caseId: tc.id,
            type: tc.type,
            similarity:
              typeof payload.top_similarity === "number"
                ? payload.top_similarity
                : 0,
            notScored: false,
            payload,
            ...check,
          });
          break;
        } catch (err: unknown) {
          abortControllerRef.current = null;
          if (
            cancelRef.current ||
            (err instanceof DOMException && err.name === "AbortError")
          ) {
            break;
          }
          upsertRow(makeNotScored(tc, "Network error"));
          break;
        }
      }
    }

    const wasCancelled = cancelRef.current;
    abortControllerRef.current = null;
    clearPendingSleep();
    setActiveCaseId(null);
    setRunNote("");
    setRunning(false);
    if (wasCancelled) {
      setCancelledNotice(true);
    }
  };

  const handleRunEval = () => runQuestions(questions, "all");

  const handleRerunFailedOrUnscored = () => {
    const failedOrUnscoredIds = new Set(
      rows.filter((r) => r.notScored || !r.passed).map((r) => r.caseId)
    );
    const targets = questions.filter((tc) => failedOrUnscoredIds.has(tc.id));
    if (targets.length === 0) return;
    runQuestions(targets, "subset");
  };

  const toggleRowExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const pct = (count: number, total: number) =>
    total === 0 ? "—" : `${Math.round((count / total) * 100)}%`;

  const scoredRows = useMemo(
    () => rows.filter((r) => !r.notScored),
    [rows]
  );
  const notScoredRows = useMemo(
    () => rows.filter((r) => r.notScored),
    [rows]
  );
  const failedRows = useMemo(
    () => scoredRows.filter((r) => !r.passed),
    [scoredRows]
  );
  const passedRows = useMemo(
    () => scoredRows.filter((r) => r.passed),
    [scoredRows]
  );
  const failedOrUnscoredCount = rows.filter(
    (r) => r.notScored || !r.passed
  ).length;

  const answerableRows = scoredRows.filter((r) => r.type === "answerable");
  const contradictionRows = scoredRows.filter((r) => r.type === "contradiction");
  const nonAbstainRows = scoredRows.filter((r) => r.type !== "unanswerable");
  const unanswerableRows = scoredRows.filter((r) => r.type === "unanswerable");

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

  const totalPassed = passedRows.length;

  const answerableCount = questions.filter((q) => q.type === "answerable").length;
  const contradictionCount = questions.filter(
    (q) => q.type === "contradiction"
  ).length;
  const unanswerableCount = questions.filter(
    (q) => q.type === "unanswerable"
  ).length;

  const filteredQuestions = useMemo(() => {
    if (activeFilter === "all") return questions;
    if (
      activeFilter === "answerable" ||
      activeFilter === "contradiction" ||
      activeFilter === "unanswerable"
    ) {
      return questions.filter((tc) => tc.type === activeFilter);
    }
    return questions.filter((tc) => {
      const res = rows.find((r) => r.caseId === tc.id);
      if (!res) return false;
      if (activeFilter === "passed") return !res.notScored && res.passed;
      if (activeFilter === "failed") return !res.notScored && !res.passed;
      if (activeFilter === "not_scored") return Boolean(res.notScored);
      return true;
    });
  }, [activeFilter, questions, rows]);

  const filterChips: Array<{
    id: EvalFilter;
    label: string;
    count: number;
  }> = [
    { id: "all", label: "All", count: questions.length },
    { id: "passed", label: "Passed", count: passedRows.length },
    { id: "failed", label: "Failed", count: failedRows.length },
    { id: "not_scored", label: "Not scored", count: notScoredRows.length },
    { id: "answerable", label: "Answerable", count: answerableCount },
    { id: "contradiction", label: "Contradiction", count: contradictionCount },
    { id: "unanswerable", label: "Unanswerable", count: unanswerableCount },
  ];

  const handleExportPdf = () => {
    if (rows.length === 0 || running) return;
    exportEvalPdf({
      thresholdUsed,
      totalQuestions: questions.length,
      answeredCount: scoredRows.length,
      passedCount: totalPassed,
      answerableCount,
      contradictionCount,
      unanswerableCount,
      metrics: [
        {
          label: "Answer accuracy",
          value: answerAcc,
          sublabel: `${answerableRows.filter((r) => r.answerPass).length}/${answerableRows.length} scored`,
          tone: "verified",
        },
        {
          label: "Citation accuracy",
          value: citationAcc,
          sublabel: `${nonAbstainRows.filter((r) => r.citationPass).length}/${nonAbstainRows.length} scored`,
          tone: "indigo",
        },
        {
          label: "Conflict detection",
          value: conflictRate,
          sublabel: `${contradictionRows.filter((r) => r.conflictPass).length}/${contradictionRows.length} scored`,
          tone: "conflict",
        },
        {
          label: "Abstain accuracy",
          value: abstainAcc,
          sublabel: `${unanswerableRows.filter((r) => r.abstainPass).length}/${unanswerableRows.length} scored`,
          tone: "abstain",
        },
        {
          label: "False-abstain rate",
          value: falseAbstainRate,
          sublabel: `${answerableRows.filter((r) => r.falseAbstain).length}/${answerableRows.length} scored`,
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
          similarity: res && !res.notScored ? res.similarity : null,
          status: !res
            ? "pending"
            : res.notScored
              ? "not_scored"
              : res.passed
                ? "pass"
                : "fail",
          detail: !res
            ? "Pending"
            : res.notScored
              ? `Not scored (API error): ${res.error ?? res.failureReason}`
              : res.passed
                ? res.passDetail || "All checks passed"
                : res.error ?? res.failureReason,
        };
      }),
    });
    setExportedRecently(true);
    window.setTimeout(() => setExportedRecently(false), 2000);
  };

  const progressPct =
    runTotal > 0 ? Math.min(100, Math.round((runPosition / runTotal) * 100)) : 0;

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
              sequentially against the unchanged query pipeline.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end shrink-0">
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
                  ? `Question ${runPosition} of ${runTotal}`
                  : rows.length > 0
                    ? "Re-run evaluation"
                    : `Run ${questions.length} eval questions`}
              </span>
            </button>

            {failedOrUnscoredCount > 0 && (
              <button
                type="button"
                disabled={running}
                onClick={handleRerunFailedOrUnscored}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-slate-300 bg-slate-100 px-4 text-[13.5px] font-semibold text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber focus-visible:ring-offset-2 whitespace-nowrap"
              >
                <RefreshCw
                  className="h-4 w-4 text-slate-600"
                  aria-hidden="true"
                />
                <span>
                  Re-run failed / unscored only ({failedOrUnscoredCount})
                </span>
              </button>
            )}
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
            {/* Live Progress Bar + Cancel */}
            {running && (
              <div
                role="status"
                aria-live="polite"
                className="glow-card mt-5 rounded-lg border border-amber/30 bg-surface p-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Loader2
                        className="h-4 w-4 shrink-0 animate-spin text-amber"
                        aria-hidden="true"
                      />
                      <span className="font-mono text-[13px] font-semibold text-ink tabular-nums">
                        Question {runPosition} of {runTotal}
                      </span>
                      <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                        ({progressPct}%)
                      </span>
                    </div>
                    {runNote && (
                      <p className="mt-1 text-[12.5px] text-ink-secondary">
                        {runNote}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelRun}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-md border border-hairline bg-white px-4 text-[13px] font-semibold text-ink transition-colors hover:border-unverified hover:bg-unverified-bg hover:text-unverified focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>Cancel</span>
                  </button>
                </div>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-elevated">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${progressPct}%`,
                      background:
                        "linear-gradient(90deg, #4338CA 0%, #0D9488 100%)",
                    }}
                  />
                </div>
              </div>
            )}

            {cancelledNotice && !running && (
              <div
                role="status"
                className="mt-5 flex items-center gap-2.5 rounded-lg border border-hairline bg-surface px-4 py-3 text-[13.5px] text-ink-secondary"
              >
                <AlertCircle
                  className="h-4 w-4 shrink-0 text-amber"
                  aria-hidden="true"
                />
                <p>
                  Evaluation run cancelled. Completed results are kept below.
                </p>
              </div>
            )}

            {notScoredRows.length > 0 && (
              <div
                role="status"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-slate-300 bg-slate-100 px-4 py-3 text-[13.5px] font-medium text-slate-700"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"
                  aria-hidden="true"
                />
                <p>
                  {notScoredRows.length}{" "}
                  {notScoredRows.length === 1 ? "question" : "questions"} not
                  scored due to API limits. Re-run to complete.
                </p>
              </div>
            )}

            {/* 5 Metric Cards with Tooltips */}
            <div className="mt-6 grid grid-cols-2 gap-3.5 md:grid-cols-3 lg:grid-cols-5">
              <div className="glow-card rounded-lg border border-hairline p-4">
                <div className="flex items-start justify-between gap-1">
                  <p className="text-[12.5px] font-medium text-ink-muted">
                    Answer accuracy
                  </p>
                  <MetricTooltip
                    label="Answer accuracy"
                    description="Passed answerable questions divided by scored answerable questions (not abstained, expected keywords matched, all quotes verified, expected doc cited)."
                  />
                </div>
                <p className="mt-2 font-mono text-[28px] font-semibold text-verified tabular-nums">
                  {answerAcc}
                </p>
                <p className="mt-1 text-[11.5px] text-ink-muted tabular-nums">
                  {rows.length > 0
                    ? `${answerableRows.filter((r) => r.answerPass).length}/${answerableRows.length} scored`
                    : `0/${answerableCount} answerable`}
                </p>
              </div>

              <div className="glow-card rounded-lg border border-hairline p-4">
                <div className="flex items-start justify-between gap-1">
                  <p className="text-[12.5px] font-medium text-ink-muted">
                    Citation accuracy
                  </p>
                  <MetricTooltip
                    label="Citation accuracy"
                    description="Scored answerable and contradiction questions where every returned citation quote matched verbatim in its source chunk."
                  />
                </div>
                <p className="mt-2 font-mono text-[28px] font-semibold text-amber tabular-nums">
                  {citationAcc}
                </p>
                <p className="mt-1 text-[11.5px] text-ink-muted tabular-nums">
                  {rows.length > 0
                    ? `${nonAbstainRows.filter((r) => r.citationPass).length}/${nonAbstainRows.length} scored`
                    : `0/${answerableCount + contradictionCount} verified`}
                </p>
              </div>

              <div className="glow-card rounded-lg border border-hairline p-4">
                <div className="flex items-start justify-between gap-1">
                  <p className="text-[12.5px] font-medium text-ink-muted">
                    Conflict detection
                  </p>
                  <MetricTooltip
                    label="Conflict detection"
                    description="Scored contradiction questions that did not abstain and reported at least one conflict between documents."
                  />
                </div>
                <p className="mt-2 font-mono text-[28px] font-semibold text-conflict tabular-nums">
                  {conflictRate}
                </p>
                <p className="mt-1 text-[11.5px] text-ink-muted tabular-nums">
                  {rows.length > 0
                    ? `${contradictionRows.filter((r) => r.conflictPass).length}/${contradictionRows.length} scored`
                    : `0/${contradictionCount} contradiction`}
                </p>
              </div>

              <div className="glow-card rounded-lg border border-hairline p-4">
                <div className="flex items-start justify-between gap-1">
                  <p className="text-[12.5px] font-medium text-ink-muted">
                    Abstain accuracy
                  </p>
                  <MetricTooltip
                    label="Abstain accuracy"
                    description="Scored unanswerable questions where the system properly abstained with 'Insufficient evidence in the case file.'"
                  />
                </div>
                <p className="mt-2 font-mono text-[28px] font-semibold text-abstain tabular-nums">
                  {abstainAcc}
                </p>
                <p className="mt-1 text-[11.5px] text-ink-muted tabular-nums">
                  {rows.length > 0
                    ? `${unanswerableRows.filter((r) => r.abstainPass).length}/${unanswerableRows.length} scored`
                    : `0/${unanswerableCount} unanswerable`}
                </p>
              </div>

              <div className="glow-card col-span-2 rounded-lg border border-hairline p-4 md:col-span-1">
                <div className="flex items-start justify-between gap-1">
                  <p className="text-[12.5px] font-medium text-ink-muted">
                    False-abstain rate
                  </p>
                  <MetricTooltip
                    label="False-abstain rate"
                    description="Scored answerable questions where the system abstained even though the case file contains sufficient evidence. Lower is better."
                  />
                </div>
                <p className="mt-2 font-mono text-[28px] font-semibold text-unverified tabular-nums">
                  {falseAbstainRate}
                </p>
                <p className="mt-1 text-[11.5px] text-ink-muted tabular-nums">
                  {rows.length > 0
                    ? `${answerableRows.filter((r) => r.falseAbstain).length}/${answerableRows.length} scored`
                    : `0/${answerableCount} answerable`}
                </p>
              </div>
            </div>

            {rows.length > 0 && (
              <p className="mt-3 text-[12.5px] font-medium text-ink-secondary tabular-nums">
                Overall passed:{" "}
                <span className="font-mono font-semibold text-ink">
                  {totalPassed}/{scoredRows.length}
                </span>
                {failedRows.length > 0 && (
                  <>
                    {" "}
                    · Failed:{" "}
                    <span className="font-mono font-semibold text-unverified">
                      {failedRows.length}
                    </span>
                  </>
                )}
                {notScoredRows.length > 0 && (
                  <>
                    {" "}
                    · Not scored (API error):{" "}
                    <span className="font-mono font-semibold text-slate-600">
                      {notScoredRows.length}
                    </span>
                  </>
                )}{" "}
                · Threshold used:{" "}
                <span className="font-mono font-semibold text-amber">
                  {thresholdUsed.toFixed(2)}
                </span>
              </p>
            )}

            {/* Filter Chips */}
            <div
              role="group"
              aria-label="Filter evaluation questions"
              className="mt-5 flex flex-wrap items-center gap-2"
            >
              {filterChips.map((chip) => {
                const active = activeFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActiveFilter(chip.id)}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                      active
                        ? "border-amber bg-amber text-white shadow-sm"
                        : "border-hairline bg-surface text-ink-secondary hover:border-amber/60 hover:bg-elevated hover:text-ink"
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        active ? "text-indigo-100" : "text-ink-muted"
                      }`}
                    >
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Per-question Expandable Pass / Fail Table */}
            <div className="glow-card mt-4 overflow-hidden rounded-lg border border-hairline">
              <div className="scroll-pane w-full overflow-x-auto">
                <table className="w-full min-w-[820px] border-collapse text-left text-[13.5px]">
                  <thead>
                    <tr className="border-b border-hairline bg-elevated text-[12px] font-semibold text-ink-muted">
                      <th className="w-10 px-2 py-3" aria-label="Expand" />
                      <th className="px-3 py-3 whitespace-nowrap">ID</th>
                      <th className="px-4 py-3">Question</th>
                      <th className="px-4 py-3 whitespace-nowrap">Type</th>
                      <th className="px-4 py-3 whitespace-nowrap">Top Sim</th>
                      <th className="px-4 py-3 whitespace-nowrap">Result</th>
                      <th className="px-4 py-3">Failure Reason / Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {filteredQuestions.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-4 py-10 text-center text-[13.5px] text-ink-muted"
                        >
                          No questions match the selected filter.
                        </td>
                      </tr>
                    ) : (
                      filteredQuestions.map((tc) => {
                        const res = rows.find((r) => r.caseId === tc.id);
                        const isRunningThis = running && activeCaseId === tc.id;
                        const isExpanded = expandedIds.has(tc.id);

                        return (
                          <Fragment key={tc.id}>
                            <tr
                              tabIndex={0}
                              aria-expanded={isExpanded}
                              onClick={() => toggleRowExpanded(tc.id)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  toggleRowExpanded(tc.id);
                                }
                              }}
                              className={`cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber ${
                                isExpanded ? "bg-elevated/70" : "hover:bg-elevated/50"
                              }`}
                            >
                              <td className="px-2 py-3.5 text-center text-ink-muted">
                                {isExpanded ? (
                                  <ChevronDown
                                    className="mx-auto h-4 w-4 text-amber"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <ChevronRight
                                    className="mx-auto h-4 w-4"
                                    aria-hidden="true"
                                  />
                                )}
                              </td>
                              <td className="px-3 py-3.5 font-mono text-[12px] font-semibold text-amber whitespace-nowrap tabular-nums">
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
                                {res && !res.notScored
                                  ? res.similarity.toFixed(3)
                                  : "—"}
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
                                ) : res.notScored ? (
                                  <span className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-[12px] font-semibold text-slate-600">
                                    <AlertCircle
                                      className="h-3.5 w-3.5"
                                      aria-hidden="true"
                                    />
                                    Not scored (API error)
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
                                  <span className="text-ink-muted">
                                    Click to inspect question
                                  </span>
                                ) : res.notScored ? (
                                  <span className="text-slate-600">
                                    {res.error ?? res.failureReason}
                                  </span>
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

                            {isExpanded && (
                              <tr className="bg-canvas/80">
                                <td colSpan={7} className="px-5 py-5">
                                  <div className="space-y-4">
                                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                      <div className="min-w-0">
                                        <p className="font-mono text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                                          Question · {tc.id}
                                        </p>
                                        <p className="mt-1 text-[14.5px] font-medium leading-snug text-ink">
                                          {tc.question}
                                        </p>
                                      </div>
                                      {res?.payload && onOpenInQueryView && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onOpenInQueryView(res.payload!);
                                          }}
                                          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-md border border-amber bg-white px-4 text-[13px] font-semibold text-amber transition-colors hover:bg-amber hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                                        >
                                          <span>Open in Query view</span>
                                          <ArrowUpRight
                                            className="h-4 w-4"
                                            aria-hidden="true"
                                          />
                                        </button>
                                      )}
                                    </div>

                                    {!res ? (
                                      <p className="rounded-md border border-hairline bg-surface p-3.5 text-[13px] text-ink-muted">
                                        This question has not been run yet. Run
                                        the evaluation to inspect the model
                                        answer, citations, conflicts, and top-5
                                        retrieved chunks.
                                      </p>
                                    ) : res.notScored || !res.payload ? (
                                      <div className="rounded-md border border-slate-300 bg-slate-100 p-3.5 text-[13px] text-slate-700">
                                        <p className="font-semibold">
                                          Not scored (API error)
                                        </p>
                                        <p className="mt-1">
                                          {res.error ?? res.failureReason}
                                        </p>
                                      </div>
                                    ) : (
                                      <div className="grid gap-4 lg:grid-cols-2">
                                        <div className="space-y-4">
                                          {/* Model Answer */}
                                          <div className="rounded-md border border-hairline bg-white p-3.5">
                                            <div className="flex items-center justify-between gap-2">
                                              <p className="font-mono text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                                                Model Answer
                                              </p>
                                              <span className="font-mono text-[11px] text-ink-muted">
                                                {res.payload.abstained
                                                  ? `abstained (${res.payload.abstain_reason ?? "insufficient_evidence"})`
                                                  : `confidence: ${res.payload.confidence}`}
                                              </span>
                                            </div>
                                            <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink">
                                              {res.payload.answer}
                                            </p>
                                            {res.payload.model_note && (
                                              <p className="mt-2 border-t border-hairline/70 pt-2 text-[12px] italic text-ink-secondary">
                                                {res.payload.model_note}
                                              </p>
                                            )}
                                          </div>

                                          {/* Verified Citations */}
                                          <div className="rounded-md border border-hairline bg-white p-3.5">
                                            <p className="font-mono text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                                              Citations ({res.payload.citations.length})
                                            </p>
                                            {res.payload.citations.length ===
                                            0 ? (
                                              <p className="mt-1.5 text-[12.5px] text-ink-muted">
                                                No citations returned.
                                              </p>
                                            ) : (
                                              <div className="mt-2 flex flex-wrap gap-2">
                                                {res.payload.citations.map(
                                                  (cit, cIdx) => (
                                                    <div
                                                      key={`${cit.chunk_id}-${cIdx}`}
                                                      className={`max-w-full rounded-md border px-2.5 py-1.5 text-[12px] ${
                                                        cit.verified
                                                          ? "border-verified-border bg-verified-bg text-verified"
                                                          : "border-unverified-border bg-unverified-bg text-unverified"
                                                      }`}
                                                    >
                                                      <span className="font-mono font-semibold">
                                                        [{cit.chunk_id}]
                                                      </span>{" "}
                                                      <span className="font-semibold">
                                                        {cit.verified
                                                          ? "Verified"
                                                          : "Unverified"}
                                                      </span>
                                                      {cit.quote && (
                                                        <p className="mt-0.5 break-words font-mono text-[11px] text-ink-secondary">
                                                          &ldquo;{cit.quote}&rdquo;
                                                        </p>
                                                      )}
                                                    </div>
                                                  )
                                                )}
                                              </div>
                                            )}
                                          </div>

                                          {/* Conflicts */}
                                          <div className="rounded-md border border-hairline bg-white p-3.5">
                                            <p className="font-mono text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                                              Conflicts ({res.payload.conflicts.length})
                                            </p>
                                            {res.payload.conflicts.length ===
                                            0 ? (
                                              <p className="mt-1.5 text-[12.5px] text-ink-muted">
                                                No conflicts reported.
                                              </p>
                                            ) : (
                                              <ul className="mt-2 space-y-2">
                                                {res.payload.conflicts.map(
                                                  (conflict, kIdx) => (
                                                    <li
                                                      key={kIdx}
                                                      className="rounded border border-conflict-border bg-conflict-bg px-3 py-2 text-[12.5px] leading-snug text-ink"
                                                    >
                                                      {conflict}
                                                    </li>
                                                  )
                                                )}
                                              </ul>
                                            )}
                                          </div>
                                        </div>

                                        {/* Top-5 Retrieved Chunks */}
                                        <div className="rounded-md border border-hairline bg-white p-3.5">
                                          <p className="font-mono text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                                            Top-5 Retrieved Chunks (threshold{" "}
                                            {res.payload.threshold.toFixed(2)})
                                          </p>
                                          <div className="mt-2.5 space-y-2.5">
                                            {res.payload.retrieved_chunks.map(
                                              (chunk) => {
                                                const barPct = Math.max(
                                                  0,
                                                  Math.min(
                                                    100,
                                                    Math.round(
                                                      chunk.similarity * 100
                                                    )
                                                  )
                                                );
                                                const aboveThreshold =
                                                  chunk.similarity >=
                                                  res.payload!.threshold;
                                                return (
                                                  <div
                                                    key={chunk.chunk_id}
                                                    className="rounded border border-hairline/80 bg-surface/70 p-2.5"
                                                  >
                                                    <div className="flex items-center justify-between gap-2">
                                                      <span className="font-mono text-[11.5px] font-semibold text-amber">
                                                        #{chunk.rank} ·{" "}
                                                        {chunk.chunk_id}
                                                      </span>
                                                      <span
                                                        className={`font-mono text-[11.5px] font-semibold tabular-nums ${
                                                          aboveThreshold
                                                            ? "text-verified"
                                                            : "text-abstain"
                                                        }`}
                                                      >
                                                        {chunk.similarity.toFixed(
                                                          3
                                                        )}
                                                      </span>
                                                    </div>
                                                    <p className="mt-0.5 truncate text-[12.5px] font-medium text-ink">
                                                      {chunk.doc_title}
                                                    </p>
                                                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-elevated">
                                                      <div
                                                        className={`h-full rounded-full ${
                                                          aboveThreshold
                                                            ? "bg-amber"
                                                            : "bg-abstain"
                                                        }`}
                                                        style={{
                                                          width: `${barPct}%`,
                                                        }}
                                                      />
                                                    </div>
                                                  </div>
                                                );
                                              }
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })
                    )}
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
