import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  FileDown,
  Loader2,
  RefreshCw,
  RotateCcw,
  SendHorizontal,
  SlidersHorizontal,
} from "lucide-react";
import { AnswerCard } from "./components/AnswerCard";
import { DocumentListPanel } from "./components/DocumentListPanel";
import { DocumentReaderModal } from "./components/DocumentReaderModal";
import { EvalView } from "./components/EvalView";
import { EvidencePanel } from "./components/EvidencePanel";
import { SuspectProfileView } from "./components/SuspectProfileView";
import { TimelineView } from "./components/TimelineView";
import type { CaseDocument, CasePayload, QueryResultPayload } from "./types";
import { exportInvestigationPdf } from "./utils/exportPdf";

type MobileTab = "documents" | "query" | "evidence";
type WorkspaceMode = "investigate" | "timeline" | "profile" | "eval";

const WORKSPACE_MODES: Array<{ id: WorkspaceMode; label: string }> = [
  { id: "investigate", label: "Investigate" },
  { id: "timeline", label: "Timeline" },
  { id: "profile", label: "Suspect Profile" },
  { id: "eval", label: "Eval" },
];

const SUGGESTED_QUESTIONS = [
  "What contradictions exist between the witness statements and the logs regarding Daniyal Rehan and whether the office was empty at 9 PM?",
  "What happened between 9:40 PM and 10:30 PM on October 22?",
  "Why did Sana Tariq log in late on October 22, and did she access PROTO-X9?",
  "What does the expense note say about the USB flash drive purchase?",
  "What is Daniyal Rehan's car license plate number, bank balance, phone records, and home address?",
];

const SUGGESTED_CHIP_LABELS = [
  "Witness vs. log conflicts",
  "9:40–10:30 PM timeline",
  "Sana's late VPN login",
  "USB expense receipt",
  "Car, bank & address (Abstain)",
];

const LOADING_STEPS = [
  "Searching",
  "Reading excerpts",
  "Verifying quotes",
] as const;

export default function App() {
  const [caseData, setCaseData] = useState<CasePayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingCase, setLoadingCase] = useState(true);

  const [workspaceMode, setWorkspaceMode] =
    useState<WorkspaceMode>("investigate");
  const [mobileTab, setMobileTab] = useState<MobileTab>("query");

  const [question, setQuestion] = useState("");
  const [threshold, setThreshold] = useState(0.55);
  const [showThresholdControls, setShowThresholdControls] = useState(false);

  const [results, setResults] = useState<QueryResultPayload[]>([]);
  const [selectedQueryId, setSelectedQueryId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [queryError, setQueryError] = useState<{
    message: string;
    question: string;
  } | null>(null);

  const [focusedChunkId, setFocusedChunkId] = useState<string | null>(null);
  const [readerState, setReaderState] = useState<{
    document: CaseDocument;
    chunkId?: string;
    quote?: string;
  } | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const loadCase = useCallback(async () => {
    try {
      setLoadingCase(true);
      setLoadError(null);
      const res = await fetch("/api/case");
      if (!res.ok) {
        throw new Error("Could not load case documents from the server.");
      }
      const data: CasePayload = await res.json();
      setCaseData(data);
      setThreshold(data.default_threshold);
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Unable to load the case file right now."
      );
    } finally {
      setLoadingCase(false);
    }
  }, []);

  useEffect(() => {
    loadCase();
  }, [loadCase]);

  // Esc closes threshold drawer when reader modal isn't open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !readerState && showThresholdControls) {
        setShowThresholdControls(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [readerState, showThresholdControls]);

  // Advance step-by-step loading indicator: Searching -> Reading excerpts -> Verifying quotes
  useEffect(() => {
    if (!submitting) {
      setLoadingStep(0);
      return;
    }
    setLoadingStep(0);
    const t1 = window.setTimeout(() => setLoadingStep(1), 900);
    const t2 = window.setTimeout(() => setLoadingStep(2), 2100);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [submitting]);

  const activeResult = useMemo(() => {
    if (results.length === 0) return null;
    if (selectedQueryId) {
      return (
        results.find((r) => r.query_id === selectedQueryId) ??
        results[results.length - 1]
      );
    }
    return results[results.length - 1];
  }, [results, selectedQueryId]);

  const citedDocCounts = useMemo(() => {
    const map = new Map<string, number>();
    if (!activeResult) return map;
    for (const cit of activeResult.citations) {
      if (cit.doc_id) {
        map.set(cit.doc_id, (map.get(cit.doc_id) ?? 0) + 1);
      }
    }
    return map;
  }, [activeResult]);

  const scrollToLatest = useCallback(() => {
    window.setTimeout(() => {
      threadEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }, 60);
  }, []);

  const handleSubmit = useCallback(
    async (rawText?: string) => {
      const text = (rawText ?? question).trim();
      if (!text || submitting) return;

      setWorkspaceMode("investigate");
      setQueryError(null);
      setSubmitting(true);
      setPendingQuestion(text);
      if (!rawText) {
        setQuestion("");
      }
      setMobileTab("query");
      scrollToLatest();

      try {
        const res = await fetch("/api/query", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: text, threshold }),
        });

        const payload = await res.json();
        if (!res.ok) {
          throw new Error(
            typeof payload?.error === "string"
              ? payload.error
              : "Query could not be completed."
          );
        }

        const result = payload as QueryResultPayload;
        setResults((prev) => [...prev, result]);
        setSelectedQueryId(result.query_id);
        setFocusedChunkId(null);
        scrollToLatest();
      } catch (err: unknown) {
        setQueryError({
          message:
            err instanceof Error
              ? err.message
              : "Something went wrong while running the query.",
          question: text,
        });
      } finally {
        setSubmitting(false);
        setPendingQuestion(null);
        textareaRef.current?.focus();
      }
    },
    [question, submitting, threshold, scrollToLatest]
  );

  const handleCitationClick = useCallback((chunkId: string) => {
    setWorkspaceMode("investigate");
    setFocusedChunkId(chunkId);
    setMobileTab("evidence");
  }, []);

  const handleFocusConsumed = useCallback(() => {
    setFocusedChunkId(null);
  }, []);

  const handleOpenDocument = useCallback((doc: CaseDocument) => {
    setReaderState({ document: doc });
  }, []);

  const handleOpenDocId = useCallback(
    (docId: string) => {
      if (!caseData) return;
      const doc = caseData.documents.find((d) => d.doc_id === docId);
      if (doc) setReaderState({ document: doc });
    },
    [caseData]
  );

  const handleOpenDocumentChunk = useCallback(
    (docId: string, chunkId: string, quote?: string) => {
      if (!caseData) return;
      const doc = caseData.documents.find((d) => d.doc_id === docId);
      if (doc) {
        setReaderState({ document: doc, chunkId, quote });
      }
    },
    [caseData]
  );

  const handleResetSession = useCallback(() => {
    setResults([]);
    setSelectedQueryId(null);
    setQueryError(null);
    setFocusedChunkId(null);
    setMobileTab("query");
    setWorkspaceMode("investigate");
  }, []);

  const handleExportPdf = useCallback(() => {
    if (results.length === 0) return;
    exportInvestigationPdf(caseData, results);
  }, [caseData, results]);

  return (
    <div className="glow-workbench-bg flex h-[100dvh] w-full flex-col overflow-hidden text-ink">
      {/* Permanent compact disclaimer banner */}
      <div
        role="note"
        aria-label="Fictional data disclaimer"
        className="glow-banner shrink-0 px-3 py-1.5 text-center text-[12px] font-semibold tracking-wide text-white"
      >
        Fictional data. AI output is a lead, not proof.
      </div>

      {/* Single-row top header */}
      <header className="glow-surface flex h-[58px] shrink-0 items-center justify-between gap-2 border-b border-hairline px-3 sm:h-[62px] sm:gap-4 sm:px-5">
        <span className="font-serif text-[19px] font-bold tracking-tight text-ink whitespace-nowrap shrink-0 sm:text-[21px]">
          ForensicQuery
        </span>

        {/* Desktop Workspace Mode Switcher (md+) */}
        <nav
          aria-label="Workspace view"
          className="hidden items-center gap-1 rounded-md border border-hairline bg-canvas p-0.5 shrink-0 md:flex"
        >
          {WORKSPACE_MODES.map((mode) => {
            const active = workspaceMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => setWorkspaceMode(mode.id)}
                className={`min-h-[44px] rounded px-3 text-[12.5px] font-medium transition-all whitespace-nowrap shrink-0 lg:px-3.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                  active
                    ? "glow-cta text-white font-semibold"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                {mode.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5 shrink-0 sm:gap-2">
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={results.length === 0}
            aria-label="Export PDF report"
            title={
              results.length === 0
                ? "Ask at least one question to export a report"
                : "Export investigation thread and citations as PDF"
            }
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-md border border-amber/40 bg-surface px-2.5 text-[12.5px] font-semibold text-amber shadow-sm transition-colors hover:border-amber hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 sm:px-3.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            <FileDown className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Export PDF</span>
          </button>

          <button
            type="button"
            onClick={handleResetSession}
            disabled={results.length === 0 && !queryError}
            aria-label="Reset session"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-md border border-hairline bg-surface px-2 text-[12.5px] font-medium text-ink transition-colors hover:border-amber hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 sm:px-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span className="hidden lg:inline">Reset</span>
          </button>
        </div>
      </header>

      {/* Mobile Workspace Mode Bar (< md) — scrolls safely inside its own container */}
      <nav
        aria-label="Workspace view"
        className="scroll-pane glow-surface flex shrink-0 gap-1.5 overflow-x-auto border-b border-hairline px-2.5 py-1.5 md:hidden"
      >
        {WORKSPACE_MODES.map((mode) => {
          const active = workspaceMode === mode.id;
          return (
            <button
              key={mode.id}
              type="button"
              onClick={() => setWorkspaceMode(mode.id)}
              className={`min-h-[44px] shrink-0 rounded-md px-3.5 text-[12.5px] font-medium transition-all whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                active
                  ? "glow-cta text-white font-semibold"
                  : "border border-hairline bg-surface text-ink-secondary hover:text-ink"
              }`}
            >
              {mode.label}
            </button>
          );
        })}
      </nav>

      {/* Mobile & tablet panel switcher when in Investigate mode */}
      {workspaceMode === "investigate" && (
        <nav
          aria-label="Investigate panels"
          className="glow-surface grid shrink-0 grid-cols-3 border-b border-hairline lg:hidden"
        >
          {(
            [
              {
                id: "documents" as MobileTab,
                label: `Docs (${caseData?.documents.length ?? 0})`,
              },
              { id: "query" as MobileTab, label: "Query" },
              {
                id: "evidence" as MobileTab,
                label: `Evidence (${activeResult?.citations.length ?? 0})`,
              },
            ] as const
          ).map((item) => {
            const active = mobileTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setMobileTab(item.id)}
                className={`min-h-[44px] border-b-2 px-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? "border-amber text-amber"
                    : "border-transparent text-ink-secondary hover:text-ink"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      )}

      {/* Content Area */}
      {loadError && !loadingCase ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="max-w-md rounded-lg border border-unverified-border bg-unverified-bg p-6 text-center">
            <AlertCircle
              className="mx-auto h-7 w-7 text-unverified"
              aria-hidden="true"
            />
            <h2 className="mt-3 font-serif text-[20px] font-semibold text-ink">
              Unable to load case file
            </h2>
            <p className="mt-1.5 text-[14px] text-ink-secondary">{loadError}</p>
            <button
              type="button"
              onClick={loadCase}
              className="glow-cta mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-md px-5 text-[13.5px] font-semibold text-white"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Retry loading
            </button>
          </div>
        </div>
      ) : workspaceMode === "timeline" ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <TimelineView
            documents={caseData?.documents ?? []}
            onOpenDocId={handleOpenDocId}
          />
        </div>
      ) : workspaceMode === "profile" ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <SuspectProfileView
            documents={caseData?.documents ?? []}
            onOpenDocId={handleOpenDocId}
          />
        </div>
      ) : workspaceMode === "eval" ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <EvalView defaultThreshold={threshold} />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* LEFT PANEL: Case Documents */}
          <div
            className={`h-full min-h-0 w-full shrink-0 lg:block lg:w-[276px] lg:border-r lg:border-hairline xl:w-[304px] ${
              mobileTab === "documents" ? "block" : "hidden"
            }`}
          >
            <DocumentListPanel
              caseId={caseData?.case_id ?? "Loading..."}
              caseTitle={caseData?.case_title ?? "Case file"}
              documents={caseData?.documents ?? []}
              totalChunks={caseData?.total_chunks ?? 0}
              citedDocCounts={citedDocCounts}
              activeDocId={readerState?.document.doc_id ?? null}
              loading={loadingCase}
              onSelectDocument={handleOpenDocument}
            />
          </div>

          {/* CENTER PANEL: Question Box, Suggested Chips & 4-State Answer Cards */}
          <main
            aria-label="Investigation query thread"
            className={`flex h-full min-h-0 min-w-0 flex-1 flex-col bg-transparent ${
              mobileTab === "query" ? "flex" : "hidden lg:flex"
            }`}
          >
            <div className="scroll-pane flex-1 overflow-y-auto px-3.5 py-5 sm:px-6 lg:px-8">
              <div className="mx-auto flex max-w-3xl flex-col gap-5">
                {results.length === 0 && !submitting ? (
                  <div className="py-6 sm:py-12">
                    <p className="font-mono text-[12px] text-amber tabular-nums">
                      {caseData?.case_id ?? "NX-IR-2026-1022"} ·{" "}
                      {caseData?.documents.length ?? 14} exhibits ·{" "}
                      {caseData?.total_chunks ?? "—"} chunks
                    </p>
                    <h1
                      className="mt-2 font-serif text-[28px] font-semibold leading-tight tracking-tight text-ink sm:text-[36px]"
                      style={{ textWrap: "balance" }}
                    >
                      Ask a question to begin
                    </h1>
                    <p className="mt-3 max-w-[60ch] text-[15.5px] leading-relaxed text-ink-secondary">
                      {caseData?.case_subtitle ??
                        "Search the Nexora Labs fictional case file using semantic retrieval, verbatim quote verification, conflict detection, and abstention guards."}
                    </p>

                    <div className="mt-7 grid grid-cols-2 gap-3 border-t border-hairline pt-5 sm:grid-cols-4">
                      <div className="rounded-md border border-verified-border bg-verified-bg px-3 py-2.5">
                        <p className="text-[12px] font-semibold text-verified">
                          Verified
                        </p>
                        <p className="mt-0.5 text-[11.5px] text-ink-secondary">
                          Exact quote matched
                        </p>
                      </div>
                      <div className="rounded-md border border-conflict-border bg-conflict-bg px-3 py-2.5">
                        <p className="text-[12px] font-semibold text-conflict">
                          Conflict
                        </p>
                        <p className="mt-0.5 text-[11.5px] text-ink-secondary">
                          Sources disagree
                        </p>
                      </div>
                      <div className="rounded-md border border-unverified-border bg-unverified-bg px-3 py-2.5">
                        <p className="text-[12px] font-semibold text-unverified">
                          Unverified
                        </p>
                        <p className="mt-0.5 text-[11.5px] text-ink-secondary">
                          Quote mismatch alert
                        </p>
                      </div>
                      <div className="rounded-md border border-abstain-border bg-abstain-bg px-3 py-2.5">
                        <p className="text-[12px] font-semibold text-abstain">
                          Abstain
                        </p>
                        <p className="mt-0.5 text-[11.5px] text-ink-secondary">
                          Insufficient evidence
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {results.map((result) => (
                      <AnswerCard
                        key={result.query_id}
                        result={result}
                        isSelected={activeResult?.query_id === result.query_id}
                        onSelect={() => setSelectedQueryId(result.query_id)}
                        onCitationClick={handleCitationClick}
                      />
                    ))}

                    {submitting && pendingQuestion && (
                      <div className="space-y-3">
                        <div className="ml-auto max-w-[88%] rounded-lg border border-hairline bg-elevated px-4 py-2.5 text-[14.5px] leading-relaxed text-ink sm:max-w-[78%]">
                          {pendingQuestion}
                        </div>

                        {/* Step-by-step loading indicator + Skeleton card */}
                        <div
                          role="status"
                          aria-live="polite"
                          className="rounded-lg border border-amber/40 bg-surface px-5 py-4"
                        >
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-[13px]">
                            {LOADING_STEPS.map((step, idx) => {
                              const done = idx < loadingStep;
                              const active = idx === loadingStep;
                              return (
                                <div
                                  key={step}
                                  className="flex items-center gap-1.5"
                                >
                                  {done ? (
                                    <Check
                                      className="h-4 w-4 text-verified"
                                      aria-hidden="true"
                                    />
                                  ) : active ? (
                                    <Loader2
                                      className="h-4 w-4 animate-spin text-amber"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <span
                                      className="h-2 w-2 rounded-full bg-hairline-strong"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span
                                    className={
                                      done
                                        ? "font-medium text-verified"
                                        : active
                                          ? "font-semibold text-amber"
                                          : "text-ink-muted"
                                    }
                                  >
                                    {step}
                                  </span>
                                  {idx < LOADING_STEPS.length - 1 && (
                                    <span
                                      aria-hidden="true"
                                      className="ml-1 text-ink-muted"
                                    >
                                      →
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          <div className="mt-4 animate-pulse space-y-2.5 border-t border-hairline pt-4">
                            <div className="h-4 w-11/12 rounded bg-elevated" />
                            <div className="h-4 w-full rounded bg-elevated" />
                            <div className="h-4 w-3/4 rounded bg-elevated" />
                            <div className="mt-3 flex gap-2 pt-1">
                              <div className="h-7 w-24 rounded bg-elevated" />
                              <div className="h-7 w-24 rounded bg-elevated" />
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {queryError && (
                  <div
                    role="alert"
                    className="flex flex-col gap-3 rounded-lg border border-unverified-border bg-unverified-bg px-4 py-3.5 text-[14px] text-ink sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle
                        className="mt-0.5 h-5 w-5 shrink-0 text-unverified"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="font-semibold text-unverified">
                          Query failed
                        </p>
                        <p className="mt-0.5 text-[13.5px] text-ink-secondary">
                          {queryError.message}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSubmit(queryError.question)}
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-md border border-unverified bg-canvas px-4 text-[13px] font-semibold text-unverified hover:bg-unverified/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                    >
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      Retry
                    </button>
                  </div>
                )}

                <div ref={threadEndRef} />
              </div>
            </div>

            {/* Bottom area: 5 suggested-question chips + pinned input bar */}
            <div className="glow-surface shrink-0 border-t border-hairline px-3.5 py-3 sm:px-6 lg:px-8">
              <div className="mx-auto max-w-3xl">
                {/* 5 Suggested Question Chips (horizontal scroll inside own container on mobile) */}
                <div
                  aria-label="Suggested questions"
                  className="scroll-pane mb-2.5 flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0"
                >
                  {SUGGESTED_QUESTIONS.map((fullQ, idx) => (
                    <button
                      key={fullQ}
                      type="button"
                      disabled={submitting}
                      onClick={() => handleSubmit(fullQ)}
                      className="inline-flex min-h-[44px] shrink-0 items-center rounded-md border border-hairline bg-surface px-3 text-[12.5px] font-medium text-ink-secondary shadow-sm transition-colors hover:border-amber hover:text-amber disabled:opacity-50 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                    >
                      {SUGGESTED_CHIP_LABELS[idx]}
                    </button>
                  ))}
                </div>

                {showThresholdControls && (
                  <div className="mb-3 flex flex-col gap-2 rounded-md border border-hairline bg-surface px-3.5 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-[13px] text-ink-secondary">
                      <span className="font-medium text-ink">
                        Abstain similarity threshold:
                      </span>{" "}
                      below{" "}
                      <span className="font-mono font-semibold text-amber tabular-nums">
                        {threshold.toFixed(2)}
                      </span>{" "}
                      returns Abstain.
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={0.2}
                        max={0.9}
                        step={0.01}
                        value={threshold}
                        onChange={(e) => setThreshold(Number(e.target.value))}
                        aria-label="Minimum cosine similarity threshold"
                        className="h-2 w-36 accent-amber"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setThreshold(caseData?.default_threshold ?? 0.55)
                        }
                        className="min-h-[44px] px-2 text-[12.5px] font-medium text-amber hover:underline whitespace-nowrap"
                      >
                        Reset
                      </button>
                    </div>
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSubmit();
                  }}
                  className="flex items-end gap-2.5"
                >
                  <textarea
                    ref={textareaRef}
                    rows={1}
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSubmit();
                      }
                    }}
                    maxLength={600}
                    placeholder="Ask a question about the case file..."
                    aria-label="Case investigation question"
                    disabled={submitting}
                    className="max-h-32 min-h-[44px] flex-1 resize-none rounded-md border border-hairline-strong bg-surface px-3.5 py-2.5 text-[15px] leading-snug text-ink placeholder:text-ink-muted shadow-sm focus:border-amber focus:outline-none focus-visible:ring-2 focus-visible:ring-amber/25 disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={submitting || question.trim().length === 0}
                    aria-label="Submit question"
                    className="glow-cta inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-md px-4 text-[14px] font-semibold text-white transition-all disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none focus:outline-none focus-visible:ring-2 focus-visible:ring-amber whitespace-nowrap"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <SendHorizontal className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">Ask</span>
                  </button>
                </form>

                <div className="mt-1.5 flex items-center justify-between gap-2 text-[12px] text-ink-muted">
                  <button
                    type="button"
                    onClick={() => setShowThresholdControls((v) => !v)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 pr-2 text-ink-secondary hover:text-amber whitespace-nowrap"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="tabular-nums">
                      Threshold: {threshold.toFixed(2)}
                    </span>
                  </button>
                  <span className="hidden sm:inline">
                    Enter to send · Shift+Enter newline · Esc closes panel
                  </span>
                  <span className="font-mono text-[11.5px] tabular-nums">
                    {question.length}/600
                  </span>
                </div>
              </div>
            </div>
          </main>

          {/* RIGHT PANEL: Evidence */}
          <div
            className={`h-full min-h-0 w-full shrink-0 lg:block lg:w-[356px] lg:border-l lg:border-hairline xl:w-[404px] ${
              mobileTab === "evidence" ? "block" : "hidden"
            }`}
          >
            <EvidencePanel
              activeResult={activeResult}
              focusedChunkId={focusedChunkId}
              onFocusConsumed={handleFocusConsumed}
              onOpenDocumentChunk={handleOpenDocumentChunk}
            />
          </div>
        </div>
      )}

      {readerState && (
        <DocumentReaderModal
          document={readerState.document}
          focusChunkId={readerState.chunkId}
          highlightQuote={readerState.quote}
          onClose={() => setReaderState(null)}
        />
      )}
    </div>
  );
}
